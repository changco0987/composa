using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using Composa.Api.Modules.Identity;
using Composa.Api.Shared;
using Composa.Api.Tests.Support;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Tests;

[Collection("api")]
public class SecurityTests(ApiFixture api)
{
    private const string Password = "correct-horse-1";

    internal static byte[] FromBase32(string s)
    {
        const string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        var bytes = new List<byte>();
        for (int i = 0, bits = 0, buffer = 0; i < s.Length; i++)
        {
            buffer = (buffer << 5) | alphabet.IndexOf(s[i]); bits += 5;
            if (bits >= 8) { bytes.Add((byte)(buffer >> (bits - 8))); bits -= 8; }
        }
        return [.. bytes];
    }

    private static string CodeAt(byte[] secret, int stepsFromNow) => Totp.Code(secret, Totp.StepAt(DateTime.UtcNow) + stepsFromNow);

    /// <summary>Turns two-factor on; returns the secret, the recovery codes and the time step of the code it used.</summary>
    private static async Task<(byte[] Secret, string[] Codes, long Step)> EnableAsync(TestUser u)
    {
        var setup = (await (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/setup", new { password = Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        var secret = FromBase32((string)setup["secret"]!);
        var step = Totp.StepAt(DateTime.UtcNow);
        var res = await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/enable", new { code = Totp.Code(secret, step) });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var codes = (await res.Content.ReadFromJsonAsync<JsonNode>())!["codes"]!.AsArray().Select(c => (string)c!).ToArray();
        return (secret, codes, step);
    }

    private async Task<HttpClient> PasswordStepAsync(TestUser u)
    {
        var c = api.Anonymous();
        var res = await c.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = (await res.Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.True((bool)body["twoFactorRequired"]!);
        Assert.Null(body["me"]);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/auth/me")).StatusCode); // not signed in yet
        return c;
    }

    [Fact]
    public void Totp_matches_the_RFC_6238_test_values()
    {
        var secret = Encoding.ASCII.GetBytes("12345678901234567890");
        Assert.Equal("94287082", Totp.Code(secret, 59 / 30, 8));
        Assert.Equal("07081804", Totp.Code(secret, 1111111109 / 30, 8));
        Assert.Equal("89005924", Totp.Code(secret, 1234567890 / 30, 8));
        Assert.Equal("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", Totp.Base32(secret));
        var now = DateTime.UtcNow;
        Assert.NotNull(Totp.Verify(secret, Totp.Code(secret, Totp.StepAt(now) - 1), now, 0)); // drift of one step is fine
        Assert.Null(Totp.Verify(secret, Totp.Code(secret, Totp.StepAt(now) - 2), now, 0));
        Assert.Null(Totp.Verify(secret, Totp.Code(secret, Totp.StepAt(now)), now, Totp.StepAt(now))); // already used
        Assert.Null(Totp.Verify(secret, "12a456", now, 0));
    }

    [Fact]
    public async Task Two_factor_sign_in_with_app_codes_and_one_time_recovery_codes()
    {
        var u = await api.NewUserAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/setup", new { password = "wrong" })).StatusCode);
        var setup = (await (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/setup", new { password = Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.StartsWith("otpauth://totp/Composa:", (string)setup["otpAuthUri"]!);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/enable", new { code = "000000" })).StatusCode);
        Assert.False((bool)(await u.GetJsonAsync("/api/auth/me"))["twoFactorEnabled"]!); // setup alone changes nothing

        var (secret, codes, step) = await EnableAsync(u);
        Assert.Equal(10, codes.Distinct().Count());
        Assert.True((bool)(await u.GetJsonAsync("/api/auth/me"))["twoFactorEnabled"]!);

        // The code used to turn it on can't be used again; the next one can. Pinned to that code's step, not the clock,
        // so a 30-second boundary between the two requests doesn't turn "the current code" into an unused one.
        var c = await PasswordStepAsync(u);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/login/two-factor", new { code = Totp.Code(secret, step) })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/login/two-factor", new { code = Totp.Code(secret, step + 1) })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/auth/me")).StatusCode);

        // A recovery code works once.
        var r1 = await PasswordStepAsync(u);
        Assert.Equal(HttpStatusCode.OK, (await r1.PostAsJsonAsync("/api/auth/login/two-factor", new { code = codes[0].ToUpperInvariant() })).StatusCode);
        var r2 = await PasswordStepAsync(u);
        Assert.Equal(HttpStatusCode.Unauthorized, (await r2.PostAsJsonAsync("/api/auth/login/two-factor", new { code = codes[0] })).StatusCode);

        // No password step, no second step.
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Anonymous().PostAsJsonAsync("/api/auth/login/two-factor", new { code = codes[1] })).StatusCode);
    }

    [Fact]
    public async Task Wrong_codes_count_toward_the_lockout()
    {
        var u = await api.NewUserAsync();
        var (secret, _, _) = await EnableAsync(u);
        var c = await PasswordStepAsync(u);
        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/login/two-factor", new { code = "000000" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/login/two-factor", new { code = CodeAt(secret, 1) })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Anonymous().PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password })).StatusCode);
    }

    private AppDbContext Db() => new(new DbContextOptionsBuilder<AppDbContext>().UseMySql(api.ConnectionString, new MySqlServerVersion(new Version(8, 0, 46))).Options);

    [Fact]
    public async Task The_same_code_sent_twice_at_once_works_only_once()
    {
        var u = await api.NewUserAsync();
        var (secret, _, _) = await EnableAsync(u);
        var a = await PasswordStepAsync(u); var b = await PasswordStepAsync(u);
        var code = CodeAt(secret, 1);
        var results = await Task.WhenAll(a.PostAsJsonAsync("/api/auth/login/two-factor", new { code }), b.PostAsJsonAsync("/api/auth/login/two-factor", new { code }));
        Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
    }

    [Fact]
    public async Task Each_lockout_in_a_row_is_longer()
    {
        var u = await api.NewUserAsync();
        await EnableAsync(u);
        async Task<TimeSpan> LockOut()
        {
            var c = await PasswordStepAsync(u);
            for (var i = 0; i < 5; i++) await c.PostAsJsonAsync("/api/auth/login/two-factor", new { code = "000000" });
            await using var db = Db();
            var end = await db.Set<User>().Where(x => x.Id == u.Id).Select(x => x.LockoutEnd).SingleAsync();
            await db.Set<User>().Where(x => x.Id == u.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.LockoutEnd, (DateTime?)null)); // skip the wait
            return end!.Value - DateTime.UtcNow;
        }
        var first = await LockOut();
        var second = await LockOut();
        Assert.InRange(first.TotalMinutes, 4, 5.1);
        Assert.InRange(second.TotalMinutes, 9, 10.1);
    }

    [Fact]
    public async Task Recovery_codes_still_work_if_the_secret_can_no_longer_be_decrypted()
    {
        var u = await api.NewUserAsync();
        var (_, codes, _) = await EnableAsync(u);
        await using (var db = Db()) // as if the Data Protection keys were lost
            await db.Set<User>().Where(x => x.Id == u.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.TotpSecret, Convert.ToBase64String(new byte[64])));
        var c = await PasswordStepAsync(u);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/login/two-factor", new { code = "123456" })).StatusCode); // not a 500
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/login/two-factor", new { code = codes[0] })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsJsonAsync("/api/auth/me/two-factor/disable", new { password = Password, code = codes[1] })).StatusCode);
    }

    [Fact]
    public async Task Turning_two_factor_on_signs_out_other_sessions_but_not_this_one()
    {
        var u = await api.NewUserAsync();
        var other = api.Anonymous();
        await other.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password });
        Assert.Equal(HttpStatusCode.OK, (await other.GetAsync("/api/auth/me")).StatusCode);
        await EnableAsync(u);
        Assert.Equal(HttpStatusCode.Unauthorized, (await other.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await u.Http.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Turning_two_factor_off_needs_the_password_and_a_code()
    {
        var u = await api.NewUserAsync();
        var (_, codes, _) = await EnableAsync(u);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/disable", new { password = "wrong", code = codes[0] })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/disable", new { password = Password, code = "000000" })).StatusCode);

        var fresh = (await (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/recovery-codes", new { code = codes[0] })).Content.ReadFromJsonAsync<JsonNode>())!["codes"]!.AsArray();
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/disable", new { password = Password, code = codes[1] })).StatusCode); // old set is gone
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/disable", new { password = Password, code = (string)fresh[0]! })).StatusCode);

        var body = (await (await api.Anonymous().PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.False((bool)body["twoFactorRequired"]!);
        Assert.Equal(u.Id.ToString(), (string)body["me"]!["id"]!);
    }

    [Fact]
    public async Task Passkey_ceremonies_need_the_password_a_fresh_challenge_and_a_real_credential()
    {
        var u = await api.NewUserAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/me/passkeys/options", new { password = "wrong" })).StatusCode);
        var opts = await u.Http.PostAsJsonAsync("/api/auth/me/passkeys/options", new { password = Password });
        var o = (await opts.Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.Equal("localhost", (string)o["rp"]!["id"]!);
        Assert.Equal("required", (string)o["authenticatorSelection"]!["residentKey"]!);
        Assert.False(string.IsNullOrEmpty((string)o["challenge"]!));

        var junk = new { id = "AQID", rawId = "AQID", type = "public-key", response = new { attestationObject = "AQID", clientDataJSON = "AQID" } };
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/me/passkeys", new { name = "Laptop", credential = junk })).StatusCode);
        // The challenge was spent by that try.
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/me/passkeys", new { name = "Laptop", credential = junk })).StatusCode);
        Assert.Empty((await u.GetJsonAsync("/api/auth/me/passkeys")).AsArray());
        Assert.Equal(HttpStatusCode.NotFound, (await u.Http.DeleteAsync($"/api/auth/me/passkeys/{Guid.NewGuid()}")).StatusCode);

        var anon = api.Anonymous();
        var signIn = (await (await anon.PostAsync("/api/auth/passkeys/sign-in/options", null)).Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.Empty(signIn["allowCredentials"]?.AsArray() ?? []);
        var assertion = new { id = "AQID", rawId = "AQID", type = "public-key", response = new { authenticatorData = "AQID", clientDataJSON = "AQID", signature = "AQID" } };
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostAsJsonAsync("/api/auth/passkeys/sign-in", new { credential = assertion })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/auth/me")).StatusCode);
    }
}
