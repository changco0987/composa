using System.Security.Claims;
using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.Identity;

public sealed record UpdateProfileRequest(string? DisplayName, bool? ShowPresence);
public sealed record ChangeEmailRequest(string Email, string CurrentPassword);
public sealed record ChangePasswordRequest(string CurrentPassword, string NewPassword);
public sealed record DeleteAccountRequest(string CurrentPassword);

public static partial class IdentityModule
{
    public const int MaxAvatarBytes = 512 * 1024;

    /// <summary>Settings for the signed-in user. Browser sign-in only: an API key must not be able to take over the account.</summary>
    private static void MapAccountEndpoints(this RouteGroupBuilder auth)
    {
        var me = auth.MapGroup("/me")
            .RequireAuthorization(p => p.AddAuthenticationSchemes(CookieAuthenticationDefaults.AuthenticationScheme).RequireAuthenticatedUser());
        me.MapPatch("", UpdateProfile).ProducesProblem(400);
        // These check the current password, so they share the sign-in rate limit.
        me.MapPut("/email", ChangeEmail).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(409).ProducesProblem(429);
        me.MapPut("/password", ChangePassword).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(429);
        me.MapPost("/delete", DeleteAccount).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(409).ProducesProblem(429);
        me.MapPost("/sign-out-others", SignOutOthers);
        me.MapPut("/avatar", UploadAvatar).DisableAntiforgery()
            .WithMetadata(new RequestSizeLimitAttribute(MaxAvatarBytes + 64 * 1024)).ProducesProblem(400).ProducesProblem(413);
        me.MapDelete("/avatar", DeleteAvatar);
    }

    /// <summary>
    /// Cookie check on every request: the cookie's session must still exist (not signed out) and be from after the last
    /// "sign out everywhere" or password change. Cookies from before sessions existed carry no session and no longer work.
    /// </summary>
    public static async Task ValidateSession(CookieValidatePrincipalContext ctx)
    {
        var id = ctx.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        var sv = int.TryParse(ctx.Principal?.FindFirstValue(SessionClaim), out var v) ? v : 0;
        var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
        if (Guid.TryParse(id, out var uid) && SessionId(ctx.Principal) is { } sid)
        {
            var row = await db.Set<User>().AsNoTracking().Where(u => u.Id == uid)
                .Select(u => new { u.SessionVersion, u.SuspendedAt, Seen = db.Set<UserSession>().Where(s => s.Id == sid && s.UserId == uid).Select(s => (DateTime?)s.LastSeenAt).FirstOrDefault() })
                .SingleOrDefaultAsync();
            if (row is { Seen: { } seen, SuspendedAt: null } && row.SessionVersion == sv)
            {
                var now = DateTime.UtcNow;
                if (now - seen > TimeSpan.FromHours(1)) await db.Set<UserSession>().Where(s => s.Id == sid).ExecuteUpdateAsync(s => s.SetProperty(x => x.LastSeenAt, now));
                return;
            }
        }
        ctx.RejectPrincipal();
        await ctx.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
    }

    private static bool PasswordOk(IPasswordHasher<User> hasher, User u, string? password) =>
        HasPassword(u) && hasher.VerifyHashedPassword(u, u.PasswordHash, password ?? "") != PasswordVerificationResult.Failed;

    private static ProblemHttpResult WrongPassword(User u) => HasPassword(u)
        ? Problems.BadRequest("Your current password is incorrect.")
        : Problems.BadRequest("Your account signs in with Google and has no password yet. Set one in Account settings first.");

    private static async Task<Results<Ok<MeDto>, ProblemHttpResult>> UpdateProfile(UpdateProfileRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        if (req.DisplayName is not null)
        {
            var name = req.DisplayName.Trim();
            if (name.Length is < 1 or > 100) return Problems.Invalid(["Display name must be 1-100 characters."]);
            u.DisplayName = name;
        }
        if (req.ShowPresence is { } show) u.ShowPresence = show;
        if (req.DisplayName is not null && ClaimedVersion(ctx) != u.SessionVersion) return Problems.Unauthorized(); // never re-issue a revoked session's cookie
        await db.SaveChangesAsync();
        if (req.DisplayName is not null) await SignIn(ctx, u); // the name is also a cookie claim
        return TypedResults.Ok(MeDto.From(u));
    }

    private static async Task<Results<Ok<MeDto>, ProblemHttpResult>> ChangeEmail(ChangeEmailRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db, IPasswordHasher<User> hasher)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        if (!PasswordOk(hasher, u, req.CurrentPassword)) return WrongPassword(u);
        var email = (req.Email ?? "").Trim().ToLowerInvariant();
        if (email.Length > 254 || !EmailRx().IsMatch(email)) return Problems.Invalid(["Enter a valid email address."]);
        if (email == u.Email) return TypedResults.Ok(MeDto.From(u));
        if (await db.Set<User>().AnyAsync(x => x.Email == email) || AdminEmails.Contains(email))
            return Problems.Conflict("Email taken", "An account with this email already exists.");
        var old = u.Email;
        u.Email = email;
        u.EmailVerified = false; // proven again by signing in with a Google account that has this address
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException ex) when (Problems.IsUniqueViolation(ex)) { return Problems.Conflict("Email taken", "An account with this email already exists."); }
        await AccountEvents.RecordAsync(ctx, u.Id, "email.change", $"{old} → {email}");
        return TypedResults.Ok(MeDto.From(u));
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> ChangePassword(ChangePasswordRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db,
        IPasswordHasher<User> hasher, IDataProtectionProvider dp)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        // Before the checks below: a Google-only account's one-use confirmation must survive a rejected new password.
        if (req.NewPassword is null || req.NewPassword.Length is < 8 or > 128) return Problems.Invalid(["Password must be 8-128 characters."]);
        // A Google-only account has no password to give: it proves Google again instead (GET /google?intent=reauth).
        if (!HasPassword(u) ? !TakeReauth(ctx, dp, u) : !PasswordOk(hasher, u, req.CurrentPassword))
            return HasPassword(u) ? WrongPassword(u) : Problems.BadRequest("Confirm with Google first, then set your password within 5 minutes.");
        var hadPassword = HasPassword(u);
        var hash = hasher.HashPassword(u, req.NewPassword);
        // A changed password ends every other session, and revokes API keys: they may have been made by whoever knew the old one.
        if (!await BumpSession(ctx, db, u, hash)) return Problems.Unauthorized();
        if (hadPassword) await db.Set<ApiKey>().Where(k => k.UserId == u.Id).ExecuteDeleteAsync(); // a first password replaces nothing
        await AccountEvents.RecordAsync(ctx, u.Id, hadPassword ? "password.change" : "password.set");
        return TypedResults.NoContent();
    }

    private static int ClaimedVersion(HttpContext ctx) => int.TryParse(ctx.User.FindFirstValue(SessionClaim), out var v) ? v : 0;

    /// <summary>
    /// Ends every other session in one conditional UPDATE: only if this browser's session is still the current one, so a stolen
    /// cookie racing a password change can't come out of it holding a fresh session. Re-signs this browser on success.
    /// </summary>
    private static async Task<bool> BumpSession(HttpContext ctx, AppDbContext db, User u, string? newPasswordHash = null)
    {
        var claimed = ClaimedVersion(ctx);
        var next = claimed + 1;
        var mine = db.Set<User>().Where(x => x.Id == u.Id && x.SessionVersion == claimed);
        var n = newPasswordHash is null
            ? await mine.ExecuteUpdateAsync(s => s.SetProperty(x => x.SessionVersion, next))
            : await mine.ExecuteUpdateAsync(s => s.SetProperty(x => x.SessionVersion, next).SetProperty(x => x.PasswordHash, newPasswordHash));
        if (n == 0) return false;
        u.SessionVersion = next;
        // Already written above; keep SignIn's save from writing it again over a concurrent bump.
        if (db.Entry(u).State != EntityState.Detached) db.Entry(u).Property(x => x.SessionVersion).OriginalValue = next;
        await db.Set<UserSession>().Where(s => s.UserId == u.Id).ExecuteDeleteAsync(); // the version already ends them; this tidies up
        await SignIn(ctx, u);
        return true;
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> SignOutOthers(HttpContext ctx, ICurrentUser me, AppDbContext db)
    {
        var u = await db.Set<User>().AsNoTracking().SingleAsync(x => x.Id == me.Id);
        if (!await BumpSession(ctx, db, u)) return Problems.Unauthorized(); // this browser stays signed in
        await AccountEvents.RecordAsync(ctx, u.Id, "sessions.end", "Signed out everywhere else");
        return TypedResults.NoContent();
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> DeleteAccount(DeleteAccountRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db,
        IPasswordHasher<User> hasher, IUserMemberships memberships)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        if (!PasswordOk(hasher, u, req.CurrentPassword)) return WrongPassword(u);
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            // Delete first: that locks the row, so an ownership transfer to us either finished before (and is counted below)
            // or waits and then finds no user (IUserDirectory.LockAsync).
            db.Remove(u); // API keys and the avatar go with it (FK cascade)
            await db.SaveChangesAsync();
            var owned = await memberships.CountOwnedAsync(u.Id);
            if (owned > 0) // rolled back when tx is disposed
                return Problems.Conflict("You own design systems", $"You own {owned} design system{(owned == 1 ? "" : "s")}. Transfer or delete {(owned == 1 ? "it" : "them")} first.");
            await memberships.RemoveUserAsync(u.Id);
            await db.Set<AccountEvent>().Where(e => e.UserId == u.Id && e.ActorId == null).ExecuteDeleteAsync(); // their own history goes with them
            await tx.CommitAsync();
        }
        await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return TypedResults.NoContent();
    }

    /// <summary>Content type from the file's first bytes; the browser's claimed type is not trusted. SVG is refused (it can carry script).</summary>
    internal static string? SniffImage(ReadOnlySpan<byte> b) =>
        b.Length >= 8 && b[..8].SequenceEqual((byte[])[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) ? "image/png"
        : b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF ? "image/jpeg"
        : b.Length >= 12 && b[..4].SequenceEqual("RIFF"u8) && b[8..12].SequenceEqual("WEBP"u8) ? "image/webp"
        : null;

    private static async Task<Results<Ok<MeDto>, ProblemHttpResult>> UploadAvatar(IFormFile file, ICurrentUser me, AppDbContext db)
    {
        if (file.Length is 0 or > MaxAvatarBytes) return Problems.BadRequest($"The picture must be at most {MaxAvatarBytes / 1024} KB.");
        using var ms = new MemoryStream();
        await file.CopyToAsync(ms);
        var bytes = ms.ToArray();
        if (SniffImage(bytes) is not { } type) return Problems.BadRequest("Use a PNG, JPEG or WebP image.");
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        var avatar = await db.Set<UserAvatar>().SingleOrDefaultAsync(a => a.UserId == u.Id);
        if (avatar is null) db.Add(new UserAvatar { UserId = u.Id, ContentType = type, Data = bytes });
        else { avatar.ContentType = type; avatar.Data = bytes; }
        u.AvatarVersion = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); // fits a JS number, unlike ticks
        await db.SaveChangesAsync();
        return TypedResults.Ok(MeDto.From(u));
    }

    private static async Task<Ok<MeDto>> DeleteAvatar(ICurrentUser me, AppDbContext db)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        await db.Set<UserAvatar>().Where(a => a.UserId == u.Id).ExecuteDeleteAsync();
        u.AvatarVersion = null;
        await db.SaveChangesAsync();
        return TypedResults.Ok(MeDto.From(u));
    }

    /// <summary>Any signed-in user may see any avatar. The URL carries ?v=&lt;version&gt;, so the response is cached for good.</summary>
    private static async Task<Results<FileContentHttpResult, ProblemHttpResult>> Avatar(Guid userId, HttpContext http, AppDbContext db)
    {
        var a = await db.Set<UserAvatar>().AsNoTracking().SingleOrDefaultAsync(x => x.UserId == userId);
        if (a is null) return Problems.NotFound();
        http.Response.Headers.CacheControl = "private, max-age=31536000, immutable";
        http.Response.Headers.XContentTypeOptions = "nosniff";
        return TypedResults.File(a.Data, a.ContentType);
    }
}
