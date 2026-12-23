using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.Identity;

public sealed record AuthProviders(bool Google);

/// <summary>
/// "Continue with Google": the standard redirect (authorization code + PKCE) flow, so no Google script runs in the page.
/// On only when Google:ClientId and Google:ClientSecret are set.
/// </summary>
/// <remarks>
/// Intents: <c>signin</c> (anyone), <c>connect</c> (signed in, password just checked by POST /me/google/connect),
/// <c>reauth</c> (signed in with Google connected: proves it again so a Google-only account can set its first password).
/// An existing account is never linked by email alone: its owner connects Google from Account settings.
/// </remarks>
public static partial class IdentityModule
{
    private const string GoogleScheme = GoogleDefaults.AuthenticationScheme;
    private const string GoogleTicketCookie = "composa.google", ReauthCookie = "composa.reauth";
    private const string SubClaim = "composa:google-sub", VerifiedClaim = "composa:google-verified";

    public static AuthenticationBuilder AddGoogleSignIn(this AuthenticationBuilder b, IConfiguration config)
    {
        if (config["Google:ClientId"] is not { Length: > 0 } id || config["Google:ClientSecret"] is not { Length: > 0 } secret) return b;
        return b.AddGoogle(GoogleScheme, o =>
        {
            o.ClientId = id;
            o.ClientSecret = secret;
            o.CallbackPath = "/api/auth/signin-google";
            o.SignInScheme = CookieAuthenticationDefaults.AuthenticationScheme; // never reached: OnTicketReceived finishes every sign-in itself
            o.CorrelationCookie.SameSite = SameSiteMode.Lax; // Google's redirect back is a cross-site top-level GET, which Lax allows
            o.CorrelationCookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
            o.ClaimActions.MapCustomJson(SubClaim, j => j.TryGetProperty("sub", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null);
            o.ClaimActions.MapCustomJson(VerifiedClaim, j => j.TryGetProperty("email_verified", out var v) && v.ValueKind == JsonValueKind.True ? "true" : null);
            o.Events.OnTicketReceived = GoogleTicketReceived;
            o.Events.OnAccessDenied = ctx => { ctx.Response.Redirect(GoogleError(ctx.Properties, "google-cancelled")); ctx.HandleResponse(); return Task.CompletedTask; };
            o.Events.OnRemoteFailure = ctx => { ctx.Response.Redirect(GoogleError(ctx.Properties, "google-failed")); ctx.HandleResponse(); return Task.CompletedTask; };
        });
    }

    private static void MapGoogleEndpoints(this RouteGroupBuilder auth)
    {
        auth.MapGet("/providers", async (IAuthenticationSchemeProvider schemes) => TypedResults.Ok(new AuthProviders(await schemes.GetSchemeAsync(GoogleScheme) is not null)))
            .AllowAnonymous();
        auth.MapGet("/google", GoogleStart).AllowAnonymous().RequireRateLimiting("auth").Produces(302).ProducesProblem(400).ProducesProblem(404);
        var me = auth.MapGroup("/me").RequireAuthorization(p => p.AddAuthenticationSchemes(CookieAuthenticationDefaults.AuthenticationScheme).RequireAuthenticatedUser());
        me.MapPost("/google/connect", GoogleConnect).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(404).ProducesProblem(429);
        me.MapDelete("/google", GoogleDisconnect).ProducesProblem(400);
    }

    /// <summary>A path on this site to return to; anything else (other sites, protocol-relative URLs) becomes "/".</summary>
    internal static string SafeReturn(string? path) =>
        path is { Length: > 0 and <= 500 } p && p[0] == '/' && (p.Length == 1 || (p[1] != '/' && p[1] != '\\')) && !p.Any(char.IsControl) ? p : "/"; // browsers drop tabs: "/\t/x" would mean "//x"

    private static string Item(AuthenticationProperties? props, string key) => props?.Items.TryGetValue(key, out var v) == true ? v ?? "" : "";

    private static string GoogleError(AuthenticationProperties? props, string code) =>
        Item(props, "intent") is "connect" or "reauth" ? $"/account/settings?google={code}" : $"/login?error={code}";

    private static async Task<Results<ChallengeHttpResult, RedirectHttpResult, ProblemHttpResult>> GoogleStart(
        string? intent, string? returnTo, HttpContext ctx, IAuthenticationSchemeProvider schemes, IDataProtectionProvider dp)
    {
        if (await schemes.GetSchemeAsync(GoogleScheme) is null) return Problems.NotFound("Google sign-in isn't set up on this server.");
        intent ??= "signin";
        if (intent is not ("signin" or "connect" or "reauth")) return Problems.BadRequest("Unknown intent.");
        var props = new AuthenticationProperties { RedirectUri = "/" };
        props.Items["intent"] = intent;
        props.Items["returnTo"] = SafeReturn(returnTo);
        if (intent != "signin")
        {
            if (await SignedInUser(ctx) is not { } who) return TypedResults.Redirect("/login");
            if (intent == "connect")
            {
                // The password was checked a moment ago by POST /me/google/connect; a stolen session alone can't add a way in.
                var raw = ctx.Request.Cookies[GoogleTicketCookie];
                ctx.Response.Cookies.Delete(GoogleTicketCookie, ShortCookie(ctx));
                if (Unprotect(dp, "GoogleConnect", raw) != $"{who.Id}|{who.SessionVersion}") return TypedResults.Redirect("/account/settings?google=expired");
            }
            props.Items["uid"] = who.Id.ToString();
        }
        props.Parameters["prompt"] = "select_account";
        return TypedResults.Challenge(props, [GoogleScheme]);
    }

    private static string? Unprotect(IDataProtectionProvider dp, string purpose, string? raw)
    {
        if (raw is null) return null;
        try { return Protector(dp, purpose).Unprotect(raw); }
        catch (CryptographicException) { return null; }
    }

    /// <summary>The user of this browser's sign-in cookie (session still current), or null.</summary>
    private static async Task<User?> SignedInUser(HttpContext ctx)
    {
        var result = await ctx.AuthenticateAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        if (!result.Succeeded || !Guid.TryParse(result.Principal.FindFirstValue(ClaimTypes.NameIdentifier), out var id)) return null;
        return await ctx.RequestServices.GetRequiredService<AppDbContext>().Set<User>().SingleOrDefaultAsync(u => u.Id == id);
    }

    private static async Task GoogleTicketReceived(TicketReceivedContext t)
    {
        t.HandleResponse(); // no external cookie: the outcome below signs in (or not) and redirects
        t.Response.Redirect(await GoogleOutcome(t.HttpContext, t.Properties, t.Principal));
    }

    private static async Task<string> GoogleOutcome(HttpContext ctx, AuthenticationProperties? props, ClaimsPrincipal? google)
    {
        var intent = Item(props, "intent");
        var returnTo = SafeReturn(Item(props, "returnTo"));
        var sub = google?.FindFirstValue(SubClaim);
        if (string.IsNullOrEmpty(sub) || sub.Length > 255) return GoogleError(props, "google-failed");
        var db = ctx.RequestServices.GetRequiredService<AppDbContext>();
        var dp = ctx.RequestServices.GetRequiredService<IDataProtectionProvider>();

        if (intent is "connect" or "reauth")
        {
            // Still the same person in this browser as when they started.
            if (await SignedInUser(ctx) is not { } me || me.Id.ToString() != Item(props, "uid")) return "/login";
            if (intent == "reauth")
            {
                if (me.GoogleId != sub) return "/account/settings?google=wrong-account";
                ctx.Response.Cookies.Append(ReauthCookie, Protector(dp, "GoogleReauth").Protect($"{me.Id}|{me.SessionVersion}", PendingTime), ShortCookie(ctx));
                return (returnTo == "/" ? "/account/settings" : returnTo.Split('?', '#')[0]) + "?google=confirmed";
            }
            if (me.GoogleId == sub) return "/account/settings?google=connected";
            if (await db.Set<User>().AnyAsync(u => u.GoogleId == sub)) return "/account/settings?google=in-use";
            me.GoogleId = sub;
            if (VerifiedEmail(google) == me.Email) me.EmailVerified = true;
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException ex) when (Problems.IsUniqueViolation(ex)) { return "/account/settings?google=in-use"; }
            await AccountEvents.RecordAsync(ctx, me.Id, "google.connect");
            return "/account/settings?google=connected";
        }

        var user = await db.Set<User>().SingleOrDefaultAsync(u => u.GoogleId == sub);
        if (user is null)
        {
            var email = (google!.FindFirstValue(ClaimTypes.Email) ?? "").Trim().ToLowerInvariant();
            if (google!.FindFirstValue(VerifiedClaim) != "true" || email.Length > 254 || !EmailRx().IsMatch(email)) return "/login?error=google-unverified";
            // Never link by email alone: whoever controls a Google account with this address isn't necessarily the account's owner.
            if (await db.Set<User>().AnyAsync(u => u.Email == email)) return "/login?error=google-email-taken";
            var name = (google!.FindFirstValue(ClaimTypes.Name) ?? "").Trim();
            if (name.Length > 100) name = name[..100];
            if (name.Length == 0) name = email[..email.IndexOf('@')];
            user = new User { Id = Guid.NewGuid(), Email = email, DisplayName = name, GoogleId = sub, EmailVerified = true, CreatedAt = DateTime.UtcNow }; // no password yet
            db.Add(user);
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException ex) when (Problems.IsUniqueViolation(ex))
            {
                // Two tabs finishing at once: the other one created it.
                db.ChangeTracker.Clear();
                user = await db.Set<User>().SingleOrDefaultAsync(u => u.GoogleId == sub);
                if (user is null) return "/login?error=google-email-taken";
            }
        }
        if (user.SuspendedAt is not null) return "/login?error=suspended";
        if (!user.EmailVerified && VerifiedEmail(google) == user.Email)
        {
            user.EmailVerified = true;
            await db.SaveChangesAsync();
        }
        if (user.TwoFactorEnabled)
        {
            // Google stands in for the password only: the authenticator code is still asked for, on the sign-in page.
            StartTwoFactor(ctx, dp, user);
            return $"/login?step=two-factor&returnTo={Uri.EscapeDataString(returnTo)}";
        }
        if (user.FailedLoginCount != 0 || user.LockoutEnd != null || user.LockoutCount != 0)
        {
            ClearFailures(user);
            await db.SaveChangesAsync();
        }
        await SignIn(ctx, user, "google");
        return returnTo;
    }

    /// <summary>Checks the password, then lets GET /google?intent=connect start within 5 minutes.</summary>
    private static async Task<Results<NoContent, ProblemHttpResult>> GoogleConnect(PasswordRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db,
        IPasswordHasher<User> hasher, IDataProtectionProvider dp, IAuthenticationSchemeProvider schemes)
    {
        if (await schemes.GetSchemeAsync(GoogleScheme) is null) return Problems.NotFound("Google sign-in isn't set up on this server.");
        var u = await db.Set<User>().AsNoTracking().SingleAsync(x => x.Id == me.Id);
        if (!PasswordOk(hasher, u, req.Password)) return WrongPassword(u);
        ctx.Response.Cookies.Append(GoogleTicketCookie, Protector(dp, "GoogleConnect").Protect($"{u.Id}|{u.SessionVersion}", PendingTime), ShortCookie(ctx));
        return TypedResults.NoContent();
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> GoogleDisconnect(HttpContext ctx, ICurrentUser me, AppDbContext db)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        if (!HasPassword(u)) return Problems.BadRequest("Set a password first, so you can still sign in without Google.");
        u.GoogleId = null;
        await db.SaveChangesAsync();
        await AccountEvents.RecordAsync(ctx, u.Id, "google.disconnect");
        return TypedResults.NoContent();
    }

    internal static bool HasPassword(User u) => u.PasswordHash.Length > 0;

    /// <summary>The Google account's email, if Google says it's verified; else null.</summary>
    private static string? VerifiedEmail(ClaimsPrincipal? google) =>
        google?.FindFirstValue(VerifiedClaim) == "true" ? (google.FindFirstValue(ClaimTypes.Email) ?? "").Trim().ToLowerInvariant() : null;

    /// <summary>
    /// The account owner, not just whoever holds the session: the current password, or for a Google-only account a Google
    /// confirmation from the last 5 minutes (GET /google?intent=reauth). Null when confirmed.
    /// </summary>
    internal static ProblemHttpResult? ConfirmOwner(HttpContext ctx, User u, string? password)
    {
        if (HasPassword(u))
            return PasswordOk(ctx.RequestServices.GetRequiredService<IPasswordHasher<User>>(), u, password) ? null : WrongPassword(u);
        return TakeReauth(ctx, ctx.RequestServices.GetRequiredService<IDataProtectionProvider>(), u) ? null
            : Problems.BadRequest("Confirm with Google first, then try again within 5 minutes.");
    }

    /// <summary>A Google-only account proved Google again in the last 5 minutes (one use).</summary>
    private static bool TakeReauth(HttpContext ctx, IDataProtectionProvider dp, User u)
    {
        var raw = ctx.Request.Cookies[ReauthCookie];
        ctx.Response.Cookies.Delete(ReauthCookie, ShortCookie(ctx));
        return Unprotect(dp, "GoogleReauth", raw) == $"{u.Id}|{u.SessionVersion}";
    }
}
