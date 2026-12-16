using System.Security.Claims;
using System.Text.RegularExpressions;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.Identity;

public sealed record RegisterRequest(string Email, string DisplayName, string Password);
public sealed record LoginRequest(string Email, string Password);
public sealed record UserDto(Guid Id, string Email, string DisplayName);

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
            await db.Set<User>().AsNoTracking().Where(u => u.Id == me.Id).Select(u => new UserDto(u.Id, u.Email, u.DisplayName)).SingleOrDefaultAsync() is { } u
                ? (Results<Ok<UserDto>, ProblemHttpResult>)TypedResults.Ok(u) : Problems.Unauthorized());

        api.MapGet("/users", async (string? query, ICurrentUser me, AppDbContext db) =>
        {
            var q = (query ?? "").Trim().ToLowerInvariant();
            if (q.Length < 2) return TypedResults.Ok(Array.Empty<UserDto>());
            var like = "%" + q.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
            var rows = await db.Set<User>().AsNoTracking()
                .Where(u => u.Id != me.Id && (EF.Functions.Like(u.Email, like) || EF.Functions.Like(u.DisplayName, like)))
                .OrderBy(u => u.DisplayName).Take(10).Select(u => new UserDto(u.Id, u.Email, u.DisplayName)).ToArrayAsync();
            return TypedResults.Ok(rows);
        }).WithTags("Auth");
    }

    private static async Task<Results<Ok<UserDto>, ProblemHttpResult>> Register(RegisterRequest req, HttpContext ctx, AppDbContext db, IPasswordHasher<User> hasher)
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
        return TypedResults.Ok(new UserDto(user.Id, user.Email, user.DisplayName));
    }

    private static async Task<Results<Ok<UserDto>, ProblemHttpResult>> Login(LoginRequest req, HttpContext ctx, AppDbContext db, IPasswordHasher<User> hasher)
    {
        var email = (req.Email ?? "").Trim().ToLowerInvariant();
        var user = await db.Set<User>().SingleOrDefaultAsync(u => u.Email == email);
        if (user is null)
        {
            hasher.HashPassword(new User(), "timing-equaliser"); // keep unknown-email timing close to a real check
            return Problems.Unauthorized();
        }
        if (user.LockoutEnd > DateTime.UtcNow)
        {
            hasher.HashPassword(user, "timing-equaliser"); // a locked account must not answer faster than a real check
            return Problems.Unauthorized();
        }

        if (hasher.VerifyHashedPassword(user, user.PasswordHash, req.Password ?? "") == PasswordVerificationResult.Failed)
        {
            // Atomic increment: parallel wrong guesses must each count, or the lockout never triggers.
            var users = db.Set<User>().Where(u => u.Id == user.Id);
            await users.ExecuteUpdateAsync(s => s.SetProperty(u => u.FailedLoginCount, u => u.FailedLoginCount + 1));
            if (await users.Select(u => u.FailedLoginCount).SingleAsync() >= MaxFailures)
            {
                DateTime? until = DateTime.UtcNow + LockoutTime; // a plain parameter: Pomelo can't translate DateTime + TimeSpan here
                await users.ExecuteUpdateAsync(s => s.SetProperty(u => u.LockoutEnd, until).SetProperty(u => u.FailedLoginCount, 0));
            }
            return Problems.Unauthorized();
        }
        if (user.FailedLoginCount != 0 || user.LockoutEnd != null)
        {
            user.FailedLoginCount = 0; user.LockoutEnd = null;
            await db.SaveChangesAsync();
        }
        await SignIn(ctx, user);
        return TypedResults.Ok(new UserDto(user.Id, user.Email, user.DisplayName));
    }

    private static Task SignIn(HttpContext ctx, User u) =>
        ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, u.Id.ToString()), new Claim(ClaimTypes.Name, u.DisplayName)],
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
    public async Task<Dictionary<Guid, UserInfo>> GetUsersAsync(IEnumerable<Guid> ids, CancellationToken ct = default)
    {
        var set = ids.Distinct().ToList();
        return await db.Set<User>().AsNoTracking().Where(u => set.Contains(u.Id))
            .Select(u => new UserInfo(u.Id, u.Email, u.DisplayName)).ToDictionaryAsync(u => u.Id, ct);
    }
}
