using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Microsoft.Extensions.Options;

namespace Composa.Api.Modules.Identity;

public enum ApiKeyScope { Read, Full }

public class ApiKey
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Name { get; set; } = "";
    public string TokenHash { get; set; } = "";
    public string Last4 { get; set; } = "";
    public ApiKeyScope Scope { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public int LifetimeDays { get; set; }
    /// <summary>Set once the key has been replaced by rotation; it then only lives out its grace period.</summary>
    public DateTime? RotatedAt { get; set; }
    public DateTime? LastUsedAt { get; set; }
}

public class ApiKeyConfiguration : IEntityTypeConfiguration<ApiKey>
{
    public void Configure(EntityTypeBuilder<ApiKey> b)
    {
        b.ToTable("ApiKeys");
        b.HasKey(x => x.Id);
        b.Property(x => x.Name).HasMaxLength(100).IsRequired();
        b.Property(x => x.TokenHash).HasMaxLength(64).IsRequired();
        b.Property(x => x.Last4).HasMaxLength(4).IsRequired();
        b.Property(x => x.Scope).HasConversion<string>().HasMaxLength(10);
        b.HasIndex(x => x.TokenHash).IsUnique();
        b.HasIndex(x => x.UserId);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>
/// Key format <c>cmp_</c> + 43 base62 chars (256 bits from the OS CSPRNG) + 6-char checksum. The prefix lets secret scanners
/// find leaked keys; the checksum rejects typos and random strings without a database lookup.
/// Only the SHA-256 of the key is stored: a fast hash is the standard for high-entropy tokens (slow hashes are for passwords).
/// </summary>
public static class ApiKeyToken
{
    public const string Prefix = "cmp_";
    private const string Alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    private const int SecretLength = 43, ChecksumLength = 6;
    public const int Length = 4 + SecretLength + ChecksumLength;

    public static string Create()
    {
        var secret = RandomNumberGenerator.GetString(Alphabet, SecretLength);
        return Prefix + secret + Checksum(secret);
    }

    public static bool IsWellFormed(string token) =>
        token.Length == Length && token.StartsWith(Prefix, StringComparison.Ordinal) && !token.AsSpan(Prefix.Length).ContainsAnyExcept(Alphabet)
        && token[^ChecksumLength..] == Checksum(token[Prefix.Length..^ChecksumLength]);

    public static string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private static string Checksum(string secret)
    {
        var v = BitConverter.ToUInt64(SHA256.HashData(Encoding.UTF8.GetBytes(secret)));
        var c = new char[ChecksumLength];
        for (var i = 0; i < c.Length; i++) { c[i] = Alphabet[(int)(v % 62)]; v /= 62; }
        return new string(c);
    }
}

public static class ApiKeyClaims
{
    public const string Scope = "composa:scope";
    public const string KeyId = "composa:api-key";
}

/// <summary><c>Authorization: Bearer cmp_…</c>. Expired keys fail; last use is recorded at most once a minute.</summary>
public sealed class ApiKeyAuthenticationHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder, AppDbContext db)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "ApiKey";

    public static bool HasBearer(HttpRequest r) => r.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase);

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!HasBearer(Request)) return AuthenticateResult.NoResult();
        var token = Request.Headers.Authorization.ToString()["Bearer ".Length..].Trim();
        if (!ApiKeyToken.IsWellFormed(token)) return AuthenticateResult.Fail("Malformed API key");

        var hash = ApiKeyToken.Hash(token);
        var now = DateTime.UtcNow;
        var row = await db.Set<ApiKey>().AsNoTracking().Where(k => k.TokenHash == hash && k.ExpiresAt > now)
            .Join(db.Set<User>().Where(u => u.SuspendedAt == null), k => k.UserId, u => u.Id, (k, u) => new { k.Id, k.UserId, k.Scope, k.LastUsedAt, u.DisplayName })
            .SingleOrDefaultAsync(Context.RequestAborted);
        if (row is null) return AuthenticateResult.Fail("Invalid or expired API key");

        if (row.LastUsedAt is null || row.LastUsedAt < now.AddMinutes(-1))
        {
            DateTime? at = now;
            await db.Set<ApiKey>().Where(k => k.Id == row.Id).ExecuteUpdateAsync(s => s.SetProperty(k => k.LastUsedAt, at), Context.RequestAborted);
        }
        var identity = new ClaimsIdentity(
        [
            new Claim(ClaimTypes.NameIdentifier, row.UserId.ToString()), new Claim(ClaimTypes.Name, row.DisplayName),
            new Claim(ApiKeyClaims.Scope, row.Scope == ApiKeyScope.Read ? "read" : "full"), new Claim(ApiKeyClaims.KeyId, row.Id.ToString()),
        ], SchemeName);
        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        Response.StatusCode = StatusCodes.Status401Unauthorized;
        Response.Headers.WWWAuthenticate = "Bearer realm=\"composa\"";
        return Task.CompletedTask;
    }
}

public sealed record ApiKeyDto(Guid Id, string Name, string Last4, ApiKeyScope Scope, DateTime CreatedAt, DateTime ExpiresAt, DateTime? RotatedAt, DateTime? LastUsedAt);
/// <summary><c>CurrentPassword</c>: Google-only accounts leave it out and confirm with Google first.</summary>
public sealed record CreateApiKeyRequest(string Name, ApiKeyScope Scope, int ExpiresInDays, string? CurrentPassword = null);
public sealed record RotateApiKeyRequest(int GraceHours, string? CurrentPassword = null);
public sealed record ApiKeySecret(ApiKeyDto Key, string Token);

public static class ApiKeysEndpoints
{
    public const int MaxActiveKeys = 20, MaxDays = 365, MaxGraceHours = 168, ListExpiredForDays = 30;

    public static void MapApiKeyEndpoints(this RouteGroupBuilder auth)
    {
        // Managing keys needs a browser sign-in: a leaked key must not be able to mint or extend keys.
        // Minting one also needs the password (it outlives the session), so those share the sign-in rate limit.
        var g = auth.MapGroup("/api-keys").WithTags("Auth")
            .RequireAuthorization(p => p.AddAuthenticationSchemes(CookieAuthenticationDefaults.AuthenticationScheme).RequireAuthenticatedUser());
        g.MapGet("", List);
        g.MapPost("", Create).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(429);
        g.MapPost("/{keyId:guid}/rotate", Rotate).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(404).ProducesProblem(429);
        g.MapDelete("/{keyId:guid}", Revoke).ProducesProblem(404);
    }

    /// <summary>Read-only keys may only read. /mcp is a POST for every call; its tools reach /api with the same key, so they are checked there.</summary>
    public static IApplicationBuilder UseApiKeyScopes(this IApplicationBuilder app) => app.Use(async (ctx, next) =>
    {
        var m = ctx.Request.Method;
        if (ctx.User.FindFirst(ApiKeyClaims.Scope)?.Value == "read" && !(HttpMethods.IsGet(m) || HttpMethods.IsHead(m) || HttpMethods.IsOptions(m))
            && !ctx.Request.Path.StartsWithSegments("/mcp"))
        {
            await Problems.Forbidden("This API key is read-only.").ExecuteAsync(ctx);
            return;
        }
        await next();
    });

    private static ApiKeyDto Dto(ApiKey k) => new(k.Id, k.Name, k.Last4, k.Scope, k.CreatedAt, k.ExpiresAt, k.RotatedAt, k.LastUsedAt);

    private static (ApiKey Key, string Token) NewKey(Guid userId, string name, ApiKeyScope scope, int days)
    {
        var token = ApiKeyToken.Create();
        var now = DateTime.UtcNow;
        return (new ApiKey
        {
            Id = Guid.NewGuid(), UserId = userId, Name = name, Scope = scope, TokenHash = ApiKeyToken.Hash(token), Last4 = token[^4..],
            CreatedAt = now, ExpiresAt = now.AddDays(days), LifetimeDays = days,
        }, token);
    }

    private static async Task<Ok<ApiKeyDto[]>> List(ICurrentUser me, AppDbContext db)
    {
        var since = DateTime.UtcNow.AddDays(-ListExpiredForDays); // long-expired keys drop off the list
        var keys = await db.Set<ApiKey>().AsNoTracking().Where(k => k.UserId == me.Id && k.ExpiresAt > since).OrderByDescending(k => k.CreatedAt).ToListAsync();
        return TypedResults.Ok(keys.Select(Dto).ToArray());
    }

    private static async Task<Results<Created<ApiKeySecret>, ProblemHttpResult>> Create(CreateApiKeyRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db)
    {
        var name = (req.Name ?? "").Trim();
        var errors = new List<string>();
        if (name.Length is < 1 or > 100) errors.Add("Name must be 1-100 characters.");
        if (req.ExpiresInDays is < 1 or > MaxDays) errors.Add($"Expiry must be 1-{MaxDays} days.");
        if (!Enum.IsDefined(req.Scope)) errors.Add("Scope must be read or full.");
        if (errors.Count > 0) return Problems.Invalid(errors);
        var now = DateTime.UtcNow;
        if (await db.Set<ApiKey>().CountAsync(k => k.UserId == me.Id && k.ExpiresAt > now) >= MaxActiveKeys)
            return Problems.BadRequest($"You can have at most {MaxActiveKeys} active keys. Revoke one first.");
        // Last, so a Google-only account's one-use confirmation isn't spent on a request that fails anyway.
        if (IdentityModule.ConfirmOwner(ctx, await db.Set<User>().AsNoTracking().SingleAsync(u => u.Id == me.Id), req.CurrentPassword) is { } denied) return denied;
        var (key, token) = NewKey(me.Id, name, req.Scope, req.ExpiresInDays);
        db.Add(key);
        await db.SaveChangesAsync();
        await AccountEvents.RecordAsync(ctx, me.Id, "api-key.create", $"{name} ({(req.Scope == ApiKeyScope.Read ? "read-only" : "full access")})");
        return TypedResults.Created($"/api/auth/api-keys/{key.Id}", new ApiKeySecret(Dto(key), token));
    }

    /// <summary>Issues a new secret with the same name, scope and lifetime; the old one keeps working only for the grace period.</summary>
    private static async Task<Results<Ok<ApiKeySecret>, ProblemHttpResult>> Rotate(Guid keyId, RotateApiKeyRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db)
    {
        if (req.GraceHours is < 0 or > MaxGraceHours) return Problems.BadRequest($"Grace period must be 0-{MaxGraceHours} hours.");
        var now = DateTime.UtcNow;
        var old = await db.Set<ApiKey>().SingleOrDefaultAsync(k => k.Id == keyId && k.UserId == me.Id && k.ExpiresAt > now);
        if (old is null) return Problems.NotFound("Active API key not found.");
        // Once only: otherwise repeated rotation mints unlimited live keys from one.
        if (old.RotatedAt is not null) return Problems.BadRequest("This key was already rotated. Rotate its replacement instead.");
        if (IdentityModule.ConfirmOwner(ctx, await db.Set<User>().AsNoTracking().SingleAsync(u => u.Id == me.Id), req.CurrentPassword) is { } denied) return denied;
        var (key, token) = NewKey(me.Id, old.Name, old.Scope, old.LifetimeDays);
        old.RotatedAt = now;
        var graceEnd = now.AddHours(req.GraceHours);
        if (graceEnd < old.ExpiresAt) old.ExpiresAt = graceEnd;
        db.Add(key);
        await db.SaveChangesAsync();
        await AccountEvents.RecordAsync(ctx, me.Id, "api-key.rotate", old.Name);
        return TypedResults.Ok(new ApiKeySecret(Dto(key), token));
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> Revoke(Guid keyId, HttpContext ctx, ICurrentUser me, AppDbContext db)
    {
        var name = await db.Set<ApiKey>().Where(k => k.Id == keyId && k.UserId == me.Id).Select(k => k.Name).SingleOrDefaultAsync();
        if (name is null || await db.Set<ApiKey>().Where(k => k.Id == keyId && k.UserId == me.Id).ExecuteDeleteAsync() == 0) return Problems.NotFound("API key not found.");
        await AccountEvents.RecordAsync(ctx, me.Id, "api-key.revoke", name);
        return TypedResults.NoContent();
    }
}
