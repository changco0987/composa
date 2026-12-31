using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Composa.Api.Tests.Support;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Tests;

[Collection("api")]
public class AdminTests(ApiFixture api)
{
    private const string Password = ApiFixture.Password;
    private static readonly object Why = new { reason = "Support ticket 42" };

    /// <summary>An admin signed in with two-factor, as the backoffice requires.</summary>
    private async Task<TestUser> AdminAsync()
    {
        var a = await api.NewUserAsync("Admin");
        await api.MakeAdminAsync(a.Id);
        return a with { Http = await TwoFactorSessionAsync(a) };
    }

    /// <summary>Turns two-factor on for the user and signs in again with it; returns the new browser.</summary>
    private async Task<HttpClient> TwoFactorSessionAsync(TestUser u)
    {
        var setup = (await (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/setup", new { password = Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        var secret = SecurityTests.FromBase32((string)setup["secret"]!);
        var step = Composa.Api.Modules.Identity.Totp.StepAt(DateTime.UtcNow);
        Assert.Equal(HttpStatusCode.OK, (await u.Http.PostAsJsonAsync("/api/auth/me/two-factor/enable", new { code = Composa.Api.Modules.Identity.Totp.Code(secret, step) })).StatusCode);
        var c = Fresh();
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/login/two-factor", new { code = Composa.Api.Modules.Identity.Totp.Code(secret, step + 1) })).StatusCode);
        return c;
    }

    /// <summary>The user's own events are written in the background: wait for the one we expect.</summary>
    private static async Task<JsonArray> WaitForAsync(Func<Task<JsonArray>> get, Func<JsonArray, bool> done)
    {
        for (var i = 0; ; i++)
        {
            var items = await get();
            if (done(items) || i == 40) return items;
            await Task.Delay(50);
        }
    }

    private HttpClient Fresh() => api.Factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true, AllowAutoRedirect = false });

    private async Task<HttpStatusCode> LoginAsync(string email, string password = Password) =>
        (await Fresh().PostAsJsonAsync("/api/auth/login", new { email, password })).StatusCode;

    [Fact]
    public async Task Only_admins_with_two_factor_get_in()
    {
        var user = await api.NewUserAsync();
        Assert.Equal(HttpStatusCode.Forbidden, await user.StatusAsync(HttpMethod.Get, "/api/admin/users"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Anonymous().GetAsync("/api/admin/users")).StatusCode);

        // Admin, but no two-factor or passkey yet.
        var a = await api.NewUserAsync();
        await api.MakeAdminAsync(a.Id);
        var res = await a.Http.GetAsync("/api/admin/users");
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        Assert.Contains("Turn on two-factor", await res.Content.ReadAsStringAsync());
        // Two-factor on, but this session signed in with just the password: a stolen password isn't enough.
        var strong = await TwoFactorSessionAsync(a);
        res = await a.Http.GetAsync("/api/admin/users");
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        Assert.Contains("sign in again", await res.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.OK, (await strong.GetAsync("/api/admin/users")).StatusCode);

        var admin = await AdminAsync();
        Assert.True((bool)(await admin.GetJsonAsync("/api/auth/me"))["isAdmin"]!);
        var page = await admin.GetJsonAsync($"/api/admin/users?query={Uri.EscapeDataString(user.Email[..^4])}"); // admins search partial emails
        Assert.Contains(page["items"]!.AsArray(), r => (string)r!["id"]! == user.Id.ToString());

        // Never with an API key, even an admin's.
        var key = (await (await admin.Http.PostAsJsonAsync("/api/auth/api-keys", new { name = "k", scope = "full", expiresInDays = 1, currentPassword = Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        var bot = api.Factory.CreateClient();
        bot.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (string)key["token"]!);
        Assert.NotEqual(HttpStatusCode.OK, (await bot.GetAsync("/api/admin/users")).StatusCode);
    }

    private AppDbContext Db() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseMySql(api.ConnectionString, new MySqlServerVersion(new Version(8, 0, 46))).Options);

    [Fact]
    public async Task Suspending_blocks_every_way_in_until_reactivated()
    {
        var admin = await AdminAsync();
        var u = await api.NewUserAsync();
        var key = (await (await u.Http.PostAsJsonAsync("/api/auth/api-keys", new { name = "k", scope = "full", expiresInDays = 1, currentPassword = Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        var bot = api.Factory.CreateClient();
        bot.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (string)key["token"]!);

        Assert.Equal(HttpStatusCode.BadRequest, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{u.Id}/suspend", new { reason = "" })); // a reason is required
        Assert.Equal(HttpStatusCode.NoContent, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{u.Id}/suspend", Why));
        Assert.Equal(HttpStatusCode.Unauthorized, (await u.Http.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await bot.GetAsync("/api/design-systems")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, await LoginAsync(u.Email));
        Assert.Equal(HttpStatusCode.Unauthorized, await LoginAsync(u.Email, "wrong-password")); // a wrong password doesn't reveal the suspension
        Assert.Equal("Support ticket 42", (string)(await admin.GetJsonAsync($"/api/admin/users/{u.Id}"))["suspendedReason"]!);

        Assert.Equal(HttpStatusCode.NoContent, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{u.Id}/reactivate", Why));
        Assert.Equal(HttpStatusCode.OK, await LoginAsync(u.Email));
        Assert.Equal(HttpStatusCode.OK, (await bot.GetAsync("/api/design-systems")).StatusCode);

        // Not on yourself, not on another admin.
        var other = await AdminAsync();
        Assert.Equal(HttpStatusCode.BadRequest, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{admin.Id}/suspend", Why));
        Assert.Equal(HttpStatusCode.BadRequest, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{other.Id}/suspend", Why));
        Assert.Equal(HttpStatusCode.NotFound, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{Guid.NewGuid()}/suspend", Why));
    }

    [Fact]
    public async Task Activity_shows_account_events_and_design_system_changes_and_the_admin_log_keeps_actions()
    {
        var admin = await AdminAsync();
        var u = await api.NewUserAsync();
        await LoginAsync(u.Email, "wrong-password");
        await LoginAsync(u.Email);
        var ds = await u.CreateDesignSystemAsync("Tracked");
        Assert.Equal(HttpStatusCode.NoContent, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{u.Id}/sign-out", Why));

        var items = await WaitForAsync(async () => (await admin.GetJsonAsync($"/api/admin/users/{u.Id}/activity"))["items"]!.AsArray(),
            xs => xs.Any(i => (string)i!["type"]! == "sign-in.failed") && xs.Any(i => (string)i!["type"]! == "sign-in" && (string)i["detail"]! == "password"));
        Assert.Contains(items, i => (string)i!["type"]! == "sign-in.failed");
        Assert.Contains(items, i => (string)i!["type"]! == "sign-in" && (string)i["detail"]! == "password");
        Assert.Contains(items, i => (string)i!["kind"]! == "design-system" && (string)i["designSystemName"]! == "Tracked");
        Assert.Contains(items, i => (string)i!["type"]! == "admin.sign-out" && i["actorName"] != null);
        Assert.Equal(HttpStatusCode.Unauthorized, (await u.Http.GetAsync("/api/auth/me")).StatusCode); // signed out everywhere

        var log = (await admin.GetJsonAsync("/api/admin/log?pageSize=100"))["items"]!.AsArray();
        Assert.Contains(log, e => (string)e!["userId"]! == u.Id.ToString() && (string)e["detail"]! == "Support ticket 42");
        _ = ds;
    }

    [Fact]
    public async Task Lists_come_in_numbered_pages_with_totals()
    {
        var admin = await AdminAsync();
        var u = await api.NewUserAsync();
        var ds = await u.CreateDesignSystemAsync("Paged");
        for (var i = 0; i < 3; i++) Assert.Equal(HttpStatusCode.NoContent, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{u.Id}/sign-out", new { reason = $"Paging {i}" }));
        _ = ds;

        // Account events (registered + 3 admin sign-outs) and the design-system edit, merged across pages without gaps or repeats.
        var first = await WaitForAsync(async () => new JsonArray((await admin.GetJsonAsync($"/api/admin/users/{u.Id}/activity?page=1&pageSize=2")).DeepClone()),
            xs => (int)xs[0]!["total"]! >= 5);
        var total = (int)first[0]!["total"]!;
        var seen = new List<string>();
        for (var pg = 1; pg <= (total + 1) / 2; pg++)
        {
            var page = await admin.GetJsonAsync($"/api/admin/users/{u.Id}/activity?page={pg}&pageSize=2");
            Assert.Equal(pg, (int)page["page"]!);
            Assert.Equal(2, (int)page["pageSize"]!);
            seen.AddRange(page["items"]!.AsArray().Select(i => $"{i!["at"]}|{i["type"]}|{i["detail"]}"));
        }
        Assert.Equal(total, seen.Count);
        Assert.Equal(total, seen.Distinct().Count());
        Assert.Contains(seen, s => s.Contains("Paging 0"));
        Assert.Contains(seen, s => s.Contains("Created"));

        var log = await admin.GetJsonAsync("/api/admin/log?page=2&pageSize=1");
        Assert.Equal(2, (int)log["page"]!);
        Assert.Single(log["items"]!.AsArray());
        Assert.True((int)log["total"]! >= 3);

        var users = await admin.GetJsonAsync("/api/admin/users?pageSize=1&page=999999999");
        Assert.Equal(10_000, (int)users["page"]!); // far past the end: clamped to the deepest page, no error
        Assert.Equal(1, (int)users["pageSize"]!);
    }

    [Fact]
    public async Task Reset_security_lets_a_locked_out_user_back_in_with_their_password()
    {
        var admin = await AdminAsync();
        var u = await api.NewUserAsync();
        await using (var db = Db()) // as if they had two-factor on and lost the phone
            await db.Set<Composa.Api.Modules.Identity.User>().Where(x => x.Id == u.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.TwoFactorEnabled, true));
        var before = await (await Fresh().PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password })).Content.ReadFromJsonAsync<JsonNode>();
        Assert.True((bool)before!["twoFactorRequired"]!);
        for (var i = 0; i < 5; i++) await LoginAsync(u.Email, "wrong-password");

        Assert.Equal(HttpStatusCode.NoContent, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{u.Id}/reset-security", Why));
        var after = await (await Fresh().PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password })).Content.ReadFromJsonAsync<JsonNode>();
        Assert.False((bool)after!["twoFactorRequired"]!);
    }

    [Fact]
    public async Task Deleting_needs_design_systems_handed_over_first()
    {
        var admin = await AdminAsync();
        var u = await api.NewUserAsync(); var heir = await api.NewUserAsync();
        var ds = await u.CreateDesignSystemAsync("Orphan");
        var del = await admin.Http.PostAsJsonAsync($"/api/admin/users/{u.Id}/delete", Why);
        Assert.Equal(HttpStatusCode.Conflict, del.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await u.Http.GetAsync("/api/auth/me")).StatusCode); // nothing happened

        Assert.Equal(HttpStatusCode.NoContent, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/design-systems/{(string)ds["id"]!}/hand-over",
            new { fromUserId = u.Id, toUserId = heir.Id, reason = "Leaving the team" }));
        Assert.Equal("owner", (string)(await heir.GetJsonAsync($"/api/design-systems/{(string)ds["id"]!}"))["myRole"]!);

        Assert.Equal(HttpStatusCode.NoContent, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{u.Id}/delete", Why));
        Assert.Equal(HttpStatusCode.NotFound, await admin.StatusAsync(HttpMethod.Get, $"/api/admin/users/{u.Id}"));
        Assert.Equal(HttpStatusCode.Unauthorized, await LoginAsync(u.Email));
        var log = (await admin.GetJsonAsync("/api/admin/log?pageSize=100"))["items"]!.AsArray();
        Assert.Contains(log, e => (string)e!["type"]! == "admin.delete" && ((string)e["detail"]!).Contains(u.Email)); // kept after the account is gone
    }

    [Fact]
    public async Task Admins_grant_and_remove_admin_and_server_admin_addresses_are_reserved()
    {
        var admin = await AdminAsync();
        var u = await api.NewUserAsync();
        Assert.Equal(HttpStatusCode.NoContent, await admin.StatusAsync(HttpMethod.Put, $"/api/admin/users/{u.Id}/admin", new { isAdmin = true, reason = "New teammate" }));
        Assert.True((bool)(await u.GetJsonAsync("/api/auth/me"))["isAdmin"]!);
        Assert.Equal(HttpStatusCode.BadRequest, await admin.StatusAsync(HttpMethod.Post, $"/api/admin/users/{u.Id}/suspend", Why)); // an admin now
        Assert.Equal(HttpStatusCode.NoContent, await admin.StatusAsync(HttpMethod.Put, $"/api/admin/users/{u.Id}/admin", new { isAdmin = false, reason = "Left" }));
        Assert.False((bool)(await u.GetJsonAsync("/api/auth/me"))["isAdmin"]!);
        Assert.Equal(HttpStatusCode.BadRequest, await admin.StatusAsync(HttpMethod.Put, $"/api/admin/users/{admin.Id}/admin", new { isAdmin = false, reason = "Oops" }));

        // A server admin's address counts only once it's verified (through Google), so whoever registered it first doesn't get in.
        var squatter = await api.NewUserAsync();
        await using (var db = Db())
            await db.Set<Composa.Api.Modules.Identity.User>().Where(x => x.Id == squatter.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.Email, ApiFixture.ServerAdminEmail));
        Assert.False((bool)(await squatter.GetJsonAsync("/api/auth/me"))["isAdmin"]!);
        await api.VerifyEmailAsync(squatter.Id);
        var me = await squatter.GetJsonAsync("/api/auth/me");
        Assert.True((bool)me["isAdmin"]!);
        Assert.True((bool)(await admin.GetJsonAsync($"/api/admin/users/{squatter.Id}"))["user"]!["serverAdmin"]!);
        Assert.Equal(HttpStatusCode.BadRequest, await admin.StatusAsync(HttpMethod.Put, $"/api/admin/users/{squatter.Id}/admin", new { isAdmin = false, reason = "Try" }));
        await using (var db = Db()) // free the address for the checks below
            await db.Set<Composa.Api.Modules.Identity.User>().Where(x => x.Id == squatter.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.Email, $"moved-{squatter.Id}@example.test"));

        // Nobody can register (or move to) the server admin's address.
        var res = await api.Anonymous().PostAsJsonAsync("/api/auth/register", new { email = ApiFixture.ServerAdminEmail, displayName = "Mallory", password = Password });
        Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, await u.StatusAsync(HttpMethod.Put, "/api/auth/me/email", new { email = ApiFixture.ServerAdminEmail, currentPassword = Password }));
    }
}
