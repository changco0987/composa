using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Shared;
using Fido2NetLib;
using Fido2NetLib.Objects;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Composa.Api.Modules.Identity;

/// <summary>A WebAuthn credential (passkey) that can sign this user in.</summary>
public class Passkey
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public byte[] CredentialId { get; set; } = [];
    public byte[] PublicKey { get; set; } = [];
    public uint SignCount { get; set; }
    public string Name { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime? LastUsedAt { get; set; }
}

/// <summary>A one-time code that stands in for an authenticator-app code. Only its SHA-256 is stored.</summary>
public class RecoveryCode
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string CodeHash { get; set; } = "";
}

public class PasskeyConfiguration : IEntityTypeConfiguration<Passkey>
{
    public void Configure(EntityTypeBuilder<Passkey> b)
    {
        b.ToTable("Passkeys");
        b.HasKey(x => x.Id);
        b.Property(x => x.CredentialId).HasMaxLength(1024).IsRequired();
        b.HasIndex(x => x.CredentialId).IsUnique();
        b.Property(x => x.PublicKey).HasMaxLength(2048).IsRequired();
        b.Property(x => x.Name).HasMaxLength(100).IsRequired();
        b.HasIndex(x => x.UserId);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

public class RecoveryCodeConfiguration : IEntityTypeConfiguration<RecoveryCode>
{
    public void Configure(EntityTypeBuilder<RecoveryCode> b)
    {
        b.ToTable("RecoveryCodes");
        b.HasKey(x => x.Id);
        b.Property(x => x.CodeHash).HasMaxLength(64).IsRequired();
        b.HasIndex(x => new { x.UserId, x.CodeHash });
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>RFC 6238 time-based codes (SHA-1, 6 digits, 30 s), as every authenticator app uses.</summary>
public static class Totp
{
    private const string Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

    public static string Base32(byte[] data)
    {
        var sb = new StringBuilder();
        for (int i = 0, bits = 0, buffer = 0; i < data.Length; i++)
        {
            buffer = (buffer << 8) | data[i]; bits += 8;
            while (bits >= 5) { sb.Append(Alphabet[(buffer >> (bits - 5)) & 31]); bits -= 5; }
            if (i == data.Length - 1 && bits > 0) sb.Append(Alphabet[(buffer << (5 - bits)) & 31]);
        }
        return sb.ToString();
    }

    public static long StepAt(DateTime utc) => new DateTimeOffset(utc, TimeSpan.Zero).ToUnixTimeSeconds() / 30;

    public static string Code(byte[] secret, long step, int digits = 6)
    {
        var counter = BitConverter.GetBytes(step);
        if (BitConverter.IsLittleEndian) Array.Reverse(counter);
        var hash = HMACSHA1.HashData(secret, counter);
        var o = hash[^1] & 0xf;
        var bin = ((hash[o] & 0x7f) << 24) | (hash[o + 1] << 16) | (hash[o + 2] << 8) | hash[o + 3];
        return (bin % (int)Math.Pow(10, digits)).ToString().PadLeft(digits, '0');
    }

    /// <summary>The matching step within one step of now (clock drift), newer than <paramref name="lastUsed"/> so a code can't be replayed; null if none.</summary>
    public static long? Verify(byte[] secret, string? code, DateTime utcNow, long lastUsed)
    {
        var c = (code ?? "").Replace(" ", "");
        if (c.Length != 6 || !c.All(char.IsAsciiDigit)) return null;
        var now = StepAt(utcNow);
        for (var s = now - 1; s <= now + 1; s++)
            if (s > lastUsed && CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Code(secret, s)), Encoding.ASCII.GetBytes(c))) return s;
        return null;
    }
}

public sealed record LoginResult(MeDto? Me, bool TwoFactorRequired);
public sealed record TwoFactorCodeRequest(string Code);
public sealed record PasswordRequest(string Password);
public sealed record DisableTwoFactorRequest(string Password, string Code);
public sealed record TwoFactorSetup(string Secret, string OtpAuthUri);
public sealed record RecoveryCodes(string[] Codes);
public sealed record PasskeyDto(Guid Id, string Name, DateTime CreatedAt, DateTime? LastUsedAt);
public sealed record AddPasskeyRequest(string Name, JsonElement Credential);
public sealed record PasskeySignInRequest(JsonElement Credential);

public static partial class IdentityModule
{
    private const string PendingCookie = "composa.2fa", CeremonyCookie = "composa.webauthn";
    private static readonly TimeSpan PendingTime = TimeSpan.FromMinutes(5);
    private const int RecoveryCodeCount = 10;

    private static void MapSecurityEndpoints(this RouteGroupBuilder auth)
    {
        // Second step of a password sign-in, and passkey sign-in: anonymous, sharing the sign-in rate limit.
        auth.MapPost("/login/two-factor", LoginTwoFactor).AllowAnonymous().RequireRateLimiting("auth").ProducesProblem(401).ProducesProblem(429);
        auth.MapPost("/passkeys/sign-in/options", PasskeySignInOptions).AllowAnonymous().RequireRateLimiting("auth");
        auth.MapPost("/passkeys/sign-in", PasskeySignIn).AllowAnonymous().RequireRateLimiting("auth").ProducesProblem(401).ProducesProblem(429);

        // Managing them: browser sign-in only, like the other account settings.
        var me = auth.MapGroup("/me").RequireAuthorization(p => p.AddAuthenticationSchemes(CookieAuthenticationDefaults.AuthenticationScheme).RequireAuthenticatedUser());
        me.MapPost("/two-factor/setup", SetupTwoFactor).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(429);
        me.MapPost("/two-factor/enable", EnableTwoFactor).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(429);
        me.MapPost("/two-factor/disable", DisableTwoFactor).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(429);
        me.MapPost("/two-factor/recovery-codes", NewRecoveryCodes).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(429);
        me.MapGet("/passkeys", ListPasskeys);
        me.MapPost("/passkeys/options", PasskeyOptions).RequireRateLimiting("auth").ProducesProblem(400).ProducesProblem(429);
        me.MapPost("/passkeys", AddPasskey).ProducesProblem(400);
        me.MapDelete("/passkeys/{passkeyId:guid}", DeletePasskey).ProducesProblem(404);
    }

    // ---- shared pieces ----

    private static ITimeLimitedDataProtector Protector(IDataProtectionProvider dp, string purpose) => dp.CreateProtector("Composa.Identity." + purpose).ToTimeLimitedDataProtector();
    private static IDataProtector SecretProtector(IDataProtectionProvider dp) => dp.CreateProtector("Composa.Identity.TotpSecret");

    private static CookieOptions ShortCookie(HttpContext ctx) => new()
    {
        HttpOnly = true, Secure = ctx.Request.IsHttps, SameSite = SameSiteMode.Strict, Path = "/api/auth", MaxAge = PendingTime, IsEssential = true,
    };

    /// <summary>Counts a failed sign-in step (password or code) toward the lockout. Atomic, so parallel guesses each count.</summary>
    /// <remarks>Each lockout in a row doubles (5 min, 10, 20 … capped near a day), so a known password can't be paired with slow code guessing.</remarks>
    private static async Task RecordFailure(AppDbContext db, Guid userId)
    {
        var users = db.Set<User>().Where(u => u.Id == userId);
        await users.ExecuteUpdateAsync(s => s.SetProperty(u => u.FailedLoginCount, u => u.FailedLoginCount + 1));
        var state = await users.Select(u => new { u.FailedLoginCount, u.LockoutCount }).SingleAsync();
        if (state.FailedLoginCount >= MaxFailures)
        {
            DateTime? until = DateTime.UtcNow + LockoutTime * Math.Pow(2, Math.Min(state.LockoutCount, 8)); // a plain parameter: Pomelo can't translate DateTime + TimeSpan here
            await users.ExecuteUpdateAsync(s => s.SetProperty(u => u.LockoutEnd, until).SetProperty(u => u.FailedLoginCount, 0).SetProperty(u => u.LockoutCount, u => u.LockoutCount + 1));
        }
    }

    /// <summary>A whole sign-in succeeded: forget past failures and lockouts. Does not save.</summary>
    private static void ClearFailures(User u) { u.FailedLoginCount = 0; u.LockoutEnd = null; u.LockoutCount = 0; }

    /// <summary>Marks a code's 30-second step used, atomically, so the same code sent twice at once only works once.</summary>
    private static async Task<bool> ClaimStep(AppDbContext db, User u, long step)
    {
        if (await db.Set<User>().Where(x => x.Id == u.Id && x.LastTotpStep < step).ExecuteUpdateAsync(s => s.SetProperty(x => x.LastTotpStep, step)) != 1) return false;
        u.LastTotpStep = step;
        return true;
    }

    /// <summary>The authenticator secret, or null if it can't be decrypted (Data Protection keys lost): recovery codes still work then.</summary>
    private static byte[]? ReadSecret(IDataProtectionProvider dp, User u)
    {
        if (u.TotpSecret is null) return null;
        try { return SecretProtector(dp).Unprotect(Convert.FromBase64String(u.TotpSecret)); }
        catch (CryptographicException) { return null; }
    }

    /// <summary>After the password: remember who is half signed in, in a short-lived encrypted cookie, until they give a code.</summary>
    private static void StartTwoFactor(HttpContext ctx, IDataProtectionProvider dp, User u) =>
        ctx.Response.Cookies.Append(PendingCookie, Protector(dp, "Pending").Protect($"{u.Id}|{u.SessionVersion}", PendingTime), ShortCookie(ctx));

    private static string HashCode(string code) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(code.Replace("-", "").Replace(" ", "").Trim().ToLowerInvariant())));

    private static async Task<string[]> ReplaceRecoveryCodes(AppDbContext db, Guid userId)
    {
        await db.Set<RecoveryCode>().Where(r => r.UserId == userId).ExecuteDeleteAsync();
        const string chars = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i to misread
        var codes = Enumerable.Range(0, RecoveryCodeCount).Select(_ =>
        {
            var s = RandomNumberGenerator.GetString(chars, 10);
            return $"{s[..5]}-{s[5..]}";
        }).ToArray();
        db.AddRange(codes.Select(c => new RecoveryCode { Id = Guid.NewGuid(), UserId = userId, CodeHash = HashCode(c) }));
        return codes;
    }

    /// <summary>A current authenticator code (marked used) or an unused recovery code (deleted). Does not save.</summary>
    private static async Task<bool> CheckSecondFactor(AppDbContext db, IDataProtectionProvider dp, User u, string? code)
    {
        if (!u.TwoFactorEnabled) return false;
        if (ReadSecret(dp, u) is { } secret && Totp.Verify(secret, code, DateTime.UtcNow, u.LastTotpStep) is { } step) return await ClaimStep(db, u, step);
        var hash = HashCode(code ?? "");
        // Deleted with a conditional DELETE, so two parallel uses of one code can't both succeed.
        return (code ?? "").Length >= 10 && await db.Set<RecoveryCode>().Where(r => r.UserId == u.Id && r.CodeHash == hash).ExecuteDeleteAsync() == 1;
    }

    private static Fido2 Fido(HttpContext ctx, IConfiguration config)
    {
        // The site's own address unless configured: passkeys are bound to the domain the person sees in the browser.
        var origin = ctx.Request.Headers.Origin.ToString();
        var host = config["Passkeys:ServerDomain"] is { Length: > 0 } d ? d : ctx.Request.Host.Host;
        var origins = config.GetSection("Passkeys:Origins").Get<string[]>() is { Length: > 0 } o ? o
            : Uri.TryCreate(origin, UriKind.Absolute, out var u) && u.Host == host ? [origin] : [];
        return new Fido2(new Fido2Configuration { RPID = host, RPName = "Composa", Origins = origins.ToHashSet() });
    }

    private static void KeepCeremony(HttpContext ctx, IDataProtectionProvider dp, string optionsJson, Guid? userId) =>
        ctx.Response.Cookies.Append(CeremonyCookie, Protector(dp, "WebAuthn").Protect($"{userId}|{optionsJson}", PendingTime), ShortCookie(ctx));

    // shortcut: the cookie is deleted in the browser only, so a copied value could be replayed within 5 minutes by whoever
    // already holds it; harmless today (the challenge belongs to them). Keep a used-challenge set if that ever changes.
    private static (Guid? UserId, string Json)? TakeCeremony(HttpContext ctx, IDataProtectionProvider dp)
    {
        var raw = ctx.Request.Cookies[CeremonyCookie];
        ctx.Response.Cookies.Delete(CeremonyCookie, ShortCookie(ctx)); // one try per challenge
        if (raw is null) return null;
        try
        {
            var s = Protector(dp, "WebAuthn").Unprotect(raw);
            var bar = s.IndexOf('|');
            return (Guid.TryParse(s[..bar], out var id) ? id : null, s[(bar + 1)..]);
        }
        catch (CryptographicException) { return null; }
    }

    // ---- sign-in ----

    private static async Task<Results<Ok<MeDto>, ProblemHttpResult>> LoginTwoFactor(TwoFactorCodeRequest req, HttpContext ctx, AppDbContext db, IDataProtectionProvider dp)
    {
        var raw = ctx.Request.Cookies[PendingCookie];
        string[] parts;
        try { parts = raw is null ? [] : Protector(dp, "Pending").Unprotect(raw).Split('|'); }
        catch (CryptographicException) { parts = []; }
        if (parts.Length != 2 || !Guid.TryParse(parts[0], out var userId))
            return Problems.Unauthorized("Your sign-in expired. Enter your email and password again.");
        var user = await db.Set<User>().SingleOrDefaultAsync(u => u.Id == userId);
        if (user is null || user.SessionVersion.ToString() != parts[1] || !user.TwoFactorEnabled || user.LockoutEnd > DateTime.UtcNow)
            return Problems.Unauthorized("Your sign-in expired. Enter your email and password again.");
        if (!await CheckSecondFactor(db, dp, user, req.Code))
        {
            await RecordFailure(db, user.Id);
            await AccountEvents.RecordAsync(ctx, user.Id, "sign-in.failed", "Wrong two-factor code");
            return Problems.Unauthorized("That code didn't work. Check your authenticator app, or use a recovery code.");
        }
        if (user.SuspendedAt is not null) return Suspended();
        ClearFailures(user);
        PasswordThrottle.Clear(user.Id, ctx);
        await db.SaveChangesAsync();
        ctx.Response.Cookies.Delete(PendingCookie, ShortCookie(ctx));
        await SignIn(ctx, user, "two-factor");
        return TypedResults.Ok(MeDto.From(user));
    }

    private static Ok<JsonNode> PasskeySignInOptions(HttpContext ctx, IConfiguration config, IDataProtectionProvider dp)
    {
        // No allow-list: the browser offers the passkeys it has for this site (discoverable credentials), so no email is needed.
        var options = Fido(ctx, config).GetAssertionOptions(new GetAssertionOptionsParams { AllowedCredentials = [], UserVerification = UserVerificationRequirement.Required });
        KeepCeremony(ctx, dp, options.ToJson(), null);
        return TypedResults.Ok(JsonNode.Parse(options.ToJson())!);
    }

    private static async Task<Results<Ok<MeDto>, ProblemHttpResult>> PasskeySignIn(PasskeySignInRequest req, HttpContext ctx, AppDbContext db, IConfiguration config, IDataProtectionProvider dp)
    {
        var fail = Problems.Unauthorized("That passkey couldn't sign you in. Try again, or use your password.");
        if (TakeCeremony(ctx, dp) is not { UserId: null } ceremony) return fail;
        AuthenticatorAssertionRawResponse? response;
        try { response = req.Credential.Deserialize<AuthenticatorAssertionRawResponse>(); } catch (JsonException) { return fail; }
        if (response is null) return fail;
        var credentialId = response.RawId;
        var key = await db.Set<Passkey>().SingleOrDefaultAsync(p => p.CredentialId == credentialId);
        if (key is null) return fail;
        var user = await db.Set<User>().SingleAsync(u => u.Id == key.UserId);
        try
        {
            var result = await Fido(ctx, config).MakeAssertionAsync(new MakeAssertionParams
            {
                AssertionResponse = response, OriginalOptions = AssertionOptions.FromJson(ceremony.Json),
                StoredPublicKey = key.PublicKey, StoredSignatureCounter = key.SignCount,
                IsUserHandleOwnerOfCredentialIdCallback = (args, _) => Task.FromResult(args.UserHandle.AsSpan().SequenceEqual(user.Id.ToByteArray())),
            });
            key.SignCount = result.SignCount;
        }
        catch (Fido2VerificationException) { return fail; }
        if (user.SuspendedAt is not null) return Suspended();
        key.LastUsedAt = DateTime.UtcNow;
        ClearFailures(user);
        await db.SaveChangesAsync();
        await SignIn(ctx, user, "passkey");
        return TypedResults.Ok(MeDto.From(user));
    }

    // ---- two-factor settings ----

    private static async Task<Results<Ok<TwoFactorSetup>, ProblemHttpResult>> SetupTwoFactor(PasswordRequest req, ICurrentUser me, AppDbContext db, IPasswordHasher<User> hasher, IDataProtectionProvider dp)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        if (!PasswordOk(hasher, u, req.Password)) return WrongPassword(u);
        if (u.TwoFactorEnabled) return Problems.BadRequest("Two-factor authentication is already on. Turn it off first to use a new authenticator.");
        var secret = RandomNumberGenerator.GetBytes(20);
        u.TotpSecret = Convert.ToBase64String(SecretProtector(dp).Protect(secret)); // stays inactive until a code proves the app has it
        u.LastTotpStep = 0;
        await db.SaveChangesAsync();
        var b32 = Totp.Base32(secret);
        var uri = $"otpauth://totp/Composa:{Uri.EscapeDataString(u.Email)}?secret={b32}&issuer=Composa&digits=6&period=30";
        return TypedResults.Ok(new TwoFactorSetup(b32, uri));
    }

    /// <remarks>Also ends every other session: people often turn this on because they suspect someone else is signed in.</remarks>
    private static async Task<Results<Ok<RecoveryCodes>, ProblemHttpResult>> EnableTwoFactor(TwoFactorCodeRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db, IDataProtectionProvider dp)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        if (u.TwoFactorEnabled) return Problems.BadRequest("Two-factor authentication is already on.");
        if (ReadSecret(dp, u) is not { } secret) return Problems.BadRequest("Start the setup first.");
        if (Totp.Verify(secret, req.Code, DateTime.UtcNow, u.LastTotpStep) is not { } step || !await ClaimStep(db, u, step))
            return Problems.BadRequest("That code didn't match. Check the time on your phone and try the newest code.");
        string[] codes;
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            u.TwoFactorEnabled = true;
            codes = await ReplaceRecoveryCodes(db, u.Id);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
        }
        await BumpSession(ctx, db, u);
        await AccountEvents.RecordAsync(ctx, u.Id, "two-factor.on");
        return TypedResults.Ok(new RecoveryCodes(codes));
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> DisableTwoFactor(DisableTwoFactorRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db, IPasswordHasher<User> hasher, IDataProtectionProvider dp)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        if (!PasswordOk(hasher, u, req.Password)) return WrongPassword(u);
        if (!u.TwoFactorEnabled) return TypedResults.NoContent();
        if (!await CheckSecondFactor(db, dp, u, req.Code))
        {
            await RecordFailure(db, u.Id);
            return Problems.BadRequest("That code didn't work. Use a current code from your app, or a recovery code.");
        }
        u.TwoFactorEnabled = false; u.TotpSecret = null; u.LastTotpStep = 0;
        await db.Set<RecoveryCode>().Where(r => r.UserId == u.Id).ExecuteDeleteAsync();
        await db.SaveChangesAsync();
        await AccountEvents.RecordAsync(ctx, u.Id, "two-factor.off");
        return TypedResults.NoContent();
    }

    private static async Task<Results<Ok<RecoveryCodes>, ProblemHttpResult>> NewRecoveryCodes(TwoFactorCodeRequest req, ICurrentUser me, AppDbContext db, IDataProtectionProvider dp)
    {
        var u = await db.Set<User>().SingleAsync(x => x.Id == me.Id);
        if (!u.TwoFactorEnabled) return Problems.BadRequest("Two-factor authentication is off.");
        if (!await CheckSecondFactor(db, dp, u, req.Code))
        {
            await RecordFailure(db, u.Id);
            return Problems.BadRequest("That code didn't work. Use a current code from your app, or a recovery code.");
        }
        await using var tx = await db.Database.BeginTransactionAsync(); // delete + insert together: a double-submit can't leave two sets valid
        var codes = await ReplaceRecoveryCodes(db, u.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return TypedResults.Ok(new RecoveryCodes(codes));
    }

    // ---- passkey settings ----

    private static async Task<Ok<PasskeyDto[]>> ListPasskeys(ICurrentUser me, AppDbContext db) =>
        TypedResults.Ok(await db.Set<Passkey>().AsNoTracking().Where(p => p.UserId == me.Id).OrderBy(p => p.CreatedAt)
            .Select(p => new PasskeyDto(p.Id, p.Name, p.CreatedAt, p.LastUsedAt)).ToArrayAsync());

    private static async Task<Results<Ok<JsonNode>, ProblemHttpResult>> PasskeyOptions(PasswordRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db,
        IPasswordHasher<User> hasher, IConfiguration config, IDataProtectionProvider dp)
    {
        var u = await db.Set<User>().AsNoTracking().SingleAsync(x => x.Id == me.Id);
        // The password again: a stolen session must not be able to add a way back in.
        if (!PasswordOk(hasher, u, req.Password)) return WrongPassword(u);
        var existing = await db.Set<Passkey>().Where(p => p.UserId == u.Id).Select(p => p.CredentialId).ToListAsync();
        var options = Fido(ctx, config).RequestNewCredential(new RequestNewCredentialParams
        {
            User = new Fido2User { Id = u.Id.ToByteArray(), Name = u.Email, DisplayName = u.DisplayName },
            ExcludeCredentials = existing.Select(id => new PublicKeyCredentialDescriptor(id)).ToList(),
            AuthenticatorSelection = new AuthenticatorSelection { ResidentKey = ResidentKeyRequirement.Required, UserVerification = UserVerificationRequirement.Required },
            AttestationPreference = AttestationConveyancePreference.None,
        });
        KeepCeremony(ctx, dp, options.ToJson(), u.Id);
        return TypedResults.Ok(JsonNode.Parse(options.ToJson())!);
    }

    private static async Task<Results<Ok<PasskeyDto>, ProblemHttpResult>> AddPasskey(AddPasskeyRequest req, HttpContext ctx, ICurrentUser me, AppDbContext db,
        IConfiguration config, IDataProtectionProvider dp)
    {
        var name = (req.Name ?? "").Trim();
        if (name.Length is < 1 or > 100) return Problems.Invalid(["Name the passkey (1-100 characters), e.g. the device it's on."]);
        if (TakeCeremony(ctx, dp) is not { } ceremony || ceremony.UserId != me.Id) return Problems.BadRequest("The passkey request expired. Try again.");
        AuthenticatorAttestationRawResponse? response;
        try { response = req.Credential.Deserialize<AuthenticatorAttestationRawResponse>(); } catch (JsonException) { response = null; }
        if (response is null) return Problems.BadRequest("The browser's passkey response couldn't be read.");
        RegisteredPublicKeyCredential cred;
        try
        {
            cred = await Fido(ctx, config).MakeNewCredentialAsync(new MakeNewCredentialParams
            {
                AttestationResponse = response, OriginalOptions = CredentialCreateOptions.FromJson(ceremony.Json),
                IsCredentialIdUniqueToUserCallback = async (args, ct) => !await db.Set<Passkey>().AnyAsync(p => p.CredentialId == args.CredentialId, ct),
            });
        }
        catch (Fido2VerificationException e) { return Problems.BadRequest($"The passkey couldn't be verified: {e.Message}"); }
        var key = new Passkey { Id = Guid.NewGuid(), UserId = me.Id, CredentialId = cred.Id, PublicKey = cred.PublicKey, SignCount = cred.SignCount, Name = name, CreatedAt = DateTime.UtcNow };
        db.Add(key);
        await db.SaveChangesAsync();
        await AccountEvents.RecordAsync(ctx, me.Id, "passkey.add", key.Name);
        return TypedResults.Ok(new PasskeyDto(key.Id, key.Name, key.CreatedAt, null));
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> DeletePasskey(Guid passkeyId, HttpContext ctx, ICurrentUser me, AppDbContext db)
    {
        if (await db.Set<Passkey>().Where(p => p.Id == passkeyId && p.UserId == me.Id).ExecuteDeleteAsync() != 1) return Problems.NotFound("Passkey not found");
        await AccountEvents.RecordAsync(ctx, me.Id, "passkey.remove");
        return TypedResults.NoContent();
    }
}
