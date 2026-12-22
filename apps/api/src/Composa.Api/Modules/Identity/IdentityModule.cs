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
public sealed record UserDto(Guid Id, string Email, string DisplayName, long? AvatarVersion);
/// <summary>The signed-in user, with their own settings.</summary>
public sealed record MeDto(Guid Id, string Email, string DisplayName, long? AvatarVersion, bool ShowPresence, bool TwoFactorEnabled, bool HasPassword, bool GoogleConnected)
{
    internal static MeDto From(User u) => new(u.Id, u.Email, u.DisplayName, u.AvatarVersion, u.ShowPresence, u.TwoFactorEnabled, IdentityModule.HasPassword(u), u.GoogleId != null);
}

public static partial class IdentityModule
{
    private static readonly TimeSpan LockoutTime = TimeSpan.FromMinutes(5);
    private const int MaxFailures = 5;

    [GeneratedRegex(@"^[^@\s]+@[^@\s]+\.[^@\s]+$")] private static partial Regex EmailRx();

    public static IServiceCollection AddIdentityModule(this IServiceCollection s)
    {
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
        auth.MapPost("/logout", async (HttpContext ctx) =>
        {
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
        api.MapGet("/users/{userId:guid}/avatar", Avatar).WithTags("Auth").Produces<byte[]>(200, "image/png").ProducesProblem(404);

        api.MapGet("/users", async (string? query, ICurrentUser me, AppDbContext db) =>
        {
            var q = (query ?? "").Trim().ToLowerInvariant();
            if (q.Length < 2) return TypedResults.Ok(Array.Empty<UserDto>());
            var like = "%" + q.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
            var rows = await db.Set<User>().AsNoTracking()
                .Where(u => u.Id != me.Id && (EF.Functions.Like(u.Email, like) || EF.Functions.Like(u.DisplayName, like)))
                .OrderBy(u => u.DisplayName).Take(10).Select(u => new UserDto(u.Id, u.Email, u.DisplayName, u.AvatarVersion)).ToArrayAsync();
            return TypedResults.Ok(rows);
        }).WithTags("Auth");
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
        if (await db.Set<User>().AnyAsync(u => u.Email == email)) return Problems.Conflict("Email taken", "An account with this email already exists.");

        var user = new User { Id = Guid.NewGuid(), Email = email, DisplayName = name, CreatedAt = DateTime.UtcNow };
        user.PasswordHash = hasher.HashPassword(user, req.Password!);
        db.Add(user);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException ex) when (Problems.IsUniqueViolation(ex)) { return Problems.Conflict("Email taken", "An account with this email already exists."); }
        await SignIn(ctx, user);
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
        if (user.LockoutEnd > DateTime.UtcNow || !HasPassword(user))
        {
            // Locked, or Google-only (no password): answer no faster than a real check, so timing reveals neither.
            hasher.HashPassword(user, "timing-equaliser");
            return Problems.Unauthorized();
        }

        if (!PasswordOk(hasher, user, req.Password))
        {
            await RecordFailure(db, user.Id);
            return Problems.Unauthorized();
        }
        // Failures are only forgiven once the whole sign-in succeeds, so code guesses keep counting toward the lockout.
        if (user.TwoFactorEnabled)
        {
            StartTwoFactor(ctx, dp, user);
            return TypedResults.Ok(new LoginResult(null, true));
        }
        if (user.FailedLoginCount != 0 || user.LockoutEnd != null || user.LockoutCount != 0)
        {
            ClearFailures(user);
            await db.SaveChangesAsync();
        }
        await SignIn(ctx, user);
        return TypedResults.Ok(new LoginResult(MeDto.From(user), false));
    }

    internal const string SessionClaim = "composa:sv";

    internal static Task SignIn(HttpContext ctx, User u) =>
        ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, u.Id.ToString()), new Claim(ClaimTypes.Name, u.DisplayName), new Claim(SessionClaim, u.SessionVersion.ToString())],
                CookieAuthenticationDefaults.AuthenticationScheme)),
            new AuthenticationProperties { IsPersistent = true });
}

internal sealed class CurrentUser(IHttpContextAccessor http) : ICurrentUser
{
    public Guid Id => Guid.Parse(http.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? throw new InvalidOperationException("Not signed in"));
    public string DisplayName => http.HttpContext?.User.Identity?.Name ?? "";
}

internal sealed class UserDirectory(AppDbContext db) : IUserDirectory
{
    public async Task<bool> LockAsync(Guid userId, CancellationToken ct = default) =>
        (await db.Database.SqlQuery<int>($"SELECT 1 AS Value FROM Users WHERE Id = {userId} FOR SHARE").ToListAsync(ct)).Count > 0;

    public async Task<Dictionary<Guid, UserInfo>> GetUsersAsync(IEnumerable<Guid> ids, CancellationToken ct = default)
    {
        var set = ids.Distinct().ToList();
        return await db.Set<User>().AsNoTracking().Where(u => set.Contains(u.Id))
            .Select(u => new UserInfo(u.Id, u.Email, u.DisplayName, u.AvatarVersion, u.ShowPresence)).ToDictionaryAsync(u => u.Id, ct);
    }
}
