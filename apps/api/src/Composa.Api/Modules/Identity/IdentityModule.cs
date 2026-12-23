using System.Security.Claims;
using System.Text.RegularExpressions;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.Identity;

public sealed record RegisterRequest(string Email, string DisplayName, string Password);
public sealed record LoginRequest(string Email, string Password);
/// <summary>A user found by search. Email is only shown to someone who typed it in full.</summary>
public sealed record UserDto(Guid Id, string? Email, string DisplayName, long? AvatarVersion, bool EmailVerified);
/// <summary>The signed-in user, with their own settings.</summary>
public sealed record MeDto(Guid Id, string Email, string DisplayName, long? AvatarVersion, bool ShowPresence, bool TwoFactorEnabled, bool HasPassword, bool GoogleConnected,
    bool EmailVerified, bool IsAdmin)
{
    internal static MeDto From(User u) => new(u.Id, u.Email, u.DisplayName, u.AvatarVersion, u.ShowPresence, u.TwoFactorEnabled, IdentityModule.HasPassword(u), u.GoogleId != null,
        u.EmailVerified, IdentityModule.IsAdmin(u));
}

public static partial class IdentityModule
{
    private static readonly TimeSpan LockoutTime = TimeSpan.FromMinutes(5);
    private const int MaxFailures = 5;

    [GeneratedRegex(@"^[^@\s]+@[^@\s]+\.[^@\s]+$")] private static partial Regex EmailRx();

    /// <summary>Addresses from <c>Admin:Emails</c> (comma-separated): always admins, and reserved so nobody else can claim them.</summary>
    /// <remarks>Static, read once at startup (<see cref="UseAdminEmails"/>): changing it means a restart, as with any setting.</remarks>
    internal static HashSet<string> AdminEmails { get; private set; } = [];

    public static void UseAdminEmails(IConfiguration config) =>
        AdminEmails = (config["Admin:Emails"] ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(e => e.ToLowerInvariant()).ToHashSet();

    internal static bool IsAdmin(User u) => u.IsAdmin || IsEnvAdmin(u);
    /// <summary>Listed in Admin:Emails, and the address is proven (via Google), so nobody who registered it first gets in.</summary>
    internal static bool IsEnvAdmin(User u) => u.EmailVerified && AdminEmails.Contains(u.Email);
    /// <summary>Cookie claim: this session signed in with a two-factor code or a passkey (the backoffice needs it).</summary>
    internal const string StrongClaim = "composa:mfa";

    private static ProblemHttpResult Suspended() => Problems.Forbidden("This account is suspended. Contact the administrator.");

    public static IServiceCollection AddIdentityModule(this IServiceCollection s)
    {
        s.AddHostedService<AccountEventCleanup>();
        s.AddHttpContextAccessor();
        s.AddScoped<ICurrentUser, CurrentUser>();
        s.AddScoped<IUserDirectory, UserDirectory>();
        s.AddSingleton<IPasswordHasher<User>, PasswordHasher<User>>();
        return s;
    }

    public static void MapIdentityEndpoints(this RouteGroupBuilder api)
    {
        var auth = api.MapGroup("/auth").WithTags("Auth");
        auth.MapPost("/register", Register).AllowAnonymous().RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(409).ProducesProblem(429);
        auth.MapPost("/login", Login).AllowAnonymous().RequireRateLimiting("auth").ProducesProblem(401).ProducesProblem(429);
        auth.MapPost("/logout", async (HttpContext ctx, AppDbContext db) =>
        {
            // Delete the session, not just the cookie: a copy of the cookie (another device, a stolen one) stops working too.
            if (SessionId(ctx.User) is { } sid && await db.Set<UserSession>().Where(s => s.Id == sid).ExecuteDeleteAsync() > 0
                && Guid.TryParse(ctx.User.FindFirstValue(ClaimTypes.NameIdentifier), out var uid))
                await AccountEvents.RecordAsync(ctx, uid, "sign-out");
            await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return TypedResults.NoContent();
        }).AllowAnonymous();
        auth.MapApiKeyEndpoints();
        auth.MapGet("/me", async (ICurrentUser me, AppDbContext db) =>
            await db.Set<User>().AsNoTracking().SingleOrDefaultAsync(u => u.Id == me.Id) is { } u
                ? (Results<Ok<MeDto>, ProblemHttpResult>)TypedResults.Ok(MeDto.From(u)) : Problems.Unauthorized());
        auth.MapAccountEndpoints();
        auth.MapSecurityEndpoints();
        auth.MapGoogleEndpoints();
        api.MapAdminEndpoints();
        api.MapGet("/users/{userId:guid}/avatar", Avatar).WithTags("Auth").Produces<byte[]>(200, "image/png").ProducesProblem(404);

        // Names match in part; an email only in full, and only then is it shown, so search can't list everyone's address.
        api.MapGet("/users", async (string? query, ICurrentUser me, AppDbContext db) =>
        {
            var q = (query ?? "").Trim().ToLowerInvariant();
            if (q.Length < 2) return TypedResults.Ok(Array.Empty<UserDto>());
            var like = "%" + q.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
            var rows = await db.Set<User>().AsNoTracking()
                .Where(u => u.Id != me.Id && (u.Email == q || EF.Functions.Like(u.DisplayName, like)))
                .OrderBy(u => u.Email == q ? 0 : 1).ThenBy(u => u.DisplayName).Take(10)
                .Select(u => new UserDto(u.Id, u.Email == q ? u.Email : null, u.DisplayName, u.AvatarVersion, u.EmailVerified)).ToArrayAsync();
            return TypedResults.Ok(rows);
        }).WithTags("Auth").RequireRateLimiting("search").ProducesProblem(429);
    }

    private static async Task<Results<Ok<MeDto>, ProblemHttpResult>> Register(RegisterRequest req, HttpContext ctx, AppDbContext db, IPasswordHasher<User> hasher)
    {
        var errors = new List<string>();
        var email = (req.Email ?? "").Trim().ToLowerInvariant();
        var name = (req.DisplayName ?? "").Trim();
        if (email.Length > 254 || !EmailRx().IsMatch(email)) errors.Add("Enter a valid email address.");
        if (name.Length is < 1 or > 100) errors.Add("Display name must be 1-100 characters.");
        if (req.Password is null || req.Password.Length is < 8 or > 128) errors.Add("Password must be 8-128 characters.");
        if (errors.Count > 0) return Problems.Invalid(errors);
        if (await db.Set<User>().AnyAsync(u => u.Email == email) || AdminEmails.Contains(email))
            return Problems.Conflict("Email taken", "An account with this email already exists.");

        var user = new User { Id = Guid.NewGuid(), Email = email, DisplayName = name, CreatedAt = DateTime.UtcNow };
        user.PasswordHash = hasher.HashPassword(user, req.Password!);
        db.Add(user);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException ex) when (Problems.IsUniqueViolation(ex)) { return Problems.Conflict("Email taken", "An account with this email already exists."); }
        await SignIn(ctx, user, "registered");
        return TypedResults.Ok(MeDto.From(user));
    }

    /// <summary>Password sign-in. With two-factor on, it doesn't sign in yet: it answers TwoFactorRequired and /login/two-factor finishes.</summary>
    private static async Task<Results<Ok<LoginResult>, ProblemHttpResult>> Login(LoginRequest req, HttpContext ctx, AppDbContext db, IPasswordHasher<User> hasher, IDataProtectionProvider dp)
    {
        var email = (req.Email ?? "").Trim().ToLowerInvariant();
        var user = await db.Set<User>().SingleOrDefaultAsync(u => u.Email == email);
        if (user is null)
        {
            hasher.HashPassword(new User(), "timing-equaliser"); // keep unknown-email timing close to a real check
            return Problems.Unauthorized();
        }
        if (user.LockoutEnd > DateTime.UtcNow || PasswordThrottle.IsLocked(user.Id, ctx) || !HasPassword(user))
        {
            // Locked, or Google-only (no password): answer no faster than a real check, so timing reveals neither.
            hasher.HashPassword(user, "timing-equaliser");
            return Problems.Unauthorized();
        }

        if (!PasswordOk(hasher, user, req.Password))
        {
            // Counted per account and network, so a stranger's wrong guesses can't lock the owner out. Wrong codes still lock the account.
            PasswordThrottle.Fail(user.Id, ctx);
            await AccountEvents.RecordAsync(ctx, user.Id, "sign-in.failed", "Wrong password");
            return Problems.Unauthorized();
        }
        if (user.SuspendedAt is not null) return Suspended(); // only told once the password is right
        // Failures are only forgiven once the whole sign-in succeeds, so code guesses keep counting toward the lockout.
        if (user.TwoFactorEnabled)
        {
            StartTwoFactor(ctx, dp, user);
            return TypedResults.Ok(new LoginResult(null, true));
        }
        PasswordThrottle.Clear(user.Id, ctx);
        if (user.FailedLoginCount != 0 || user.LockoutEnd != null || user.LockoutCount != 0)
        {
            ClearFailures(user);
            await db.SaveChangesAsync();
        }
        await SignIn(ctx, user, "password");
        return TypedResults.Ok(new LoginResult(MeDto.From(user), false));
    }

    internal const string SessionClaim = "composa:sv", SessionIdClaim = "composa:sid";
    internal static readonly TimeSpan CookieLifetime = TimeSpan.FromDays(14);

    internal static Guid? SessionId(ClaimsPrincipal? p) => Guid.TryParse(p?.FindFirstValue(SessionIdClaim), out var g) ? g : null;

    /// <summary>Starts a session (replacing this browser's previous one) and issues its cookie. <paramref name="method"/>: a new sign-in, recorded.</summary>
    internal static async Task SignIn(HttpContext ctx, User u, string? method = null)
    {
        var db = ctx.RequestServices.GetRequiredService<AppDbContext>();
        var now = DateTime.UtcNow;
        // On the Google callback the cookie hasn't been read yet, so read it here to replace that browser's old session.
        var previous = ctx.User.Identity?.IsAuthenticated == true ? SessionId(ctx.User)
            : SessionId((await ctx.AuthenticateAsync(CookieAuthenticationDefaults.AuthenticationScheme)).Principal);
        var idleSince = now - CookieLifetime; // a plain parameter: Pomelo can't translate DateTime - TimeSpan here
        await db.Set<UserSession>().Where(s => s.UserId == u.Id && (s.Id == previous || s.LastSeenAt < idleSince)).ExecuteDeleteAsync();
        // A fresh sign-in says how; re-issuing the cookie (name change, password change) keeps what this session had.
        var strong = method is null ? ctx.User.HasClaim(StrongClaim, "1") : method is "two-factor" or "passkey";
        var session = new UserSession { Id = Guid.NewGuid(), UserId = u.Id, CreatedAt = now, LastSeenAt = now };
        db.Add(session); // callers have saved their own changes by now
        await db.SaveChangesAsync();
        await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, u.Id.ToString()), new Claim(ClaimTypes.Name, u.DisplayName), new Claim(SessionClaim, u.SessionVersion.ToString()),
                 new Claim(SessionIdClaim, session.Id.ToString()), .. (strong ? new[] { new Claim(StrongClaim, "1") } : [])],
                CookieAuthenticationDefaults.AuthenticationScheme)),
            new AuthenticationProperties { IsPersistent = true });
        if (method is not null) await AccountEvents.RecordAsync(ctx, u.Id, "sign-in", method);
    }
}

internal sealed class CurrentUser(IHttpContextAccessor http) : ICurrentUser
{
    public Guid Id => Guid.Parse(http.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? throw new InvalidOperationException("Not signed in"));
    public string DisplayName => http.HttpContext?.User.Identity?.Name ?? "";
}

internal sealed class UserDirectory(AppDbContext db, IAuthenticationSchemeProvider schemes) : IUserDirectory
{
    public async Task<bool> VerifiesEmailsAsync() => await schemes.GetSchemeAsync(Microsoft.AspNetCore.Authentication.Google.GoogleDefaults.AuthenticationScheme) is not null;

    public async Task<bool> LockAsync(Guid userId, CancellationToken ct = default) =>
        (await db.Database.SqlQuery<int>($"SELECT 1 AS Value FROM Users WHERE Id = {userId} FOR SHARE").ToListAsync(ct)).Count > 0;

    public async Task<Dictionary<Guid, UserInfo>> GetUsersAsync(IEnumerable<Guid> ids, CancellationToken ct = default)
    {
        var set = ids.Distinct().ToList();
        return await db.Set<User>().AsNoTracking().Where(u => set.Contains(u.Id))
            .Select(u => new UserInfo(u.Id, u.Email, u.DisplayName, u.AvatarVersion, u.ShowPresence, u.EmailVerified)).ToDictionaryAsync(u => u.Id, ct);
    }
}
