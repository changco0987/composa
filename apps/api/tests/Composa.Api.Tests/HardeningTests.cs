using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Composa.Api.Tests.Support;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Hosting;

namespace Composa.Api.Tests;

[Collection("api")]
public class HardeningTests(ApiFixture api)
{
    private const string Password = ApiFixture.Password;

    [Fact]
    public async Task Signing_out_ends_the_session_for_every_copy_of_the_cookie()
    {
        var u = await api.NewUserAsync();
        var cookie = await SignInCookieAsync(u.Email);
        var copy = api.Factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        copy.DefaultRequestHeaders.Add("Cookie", cookie);
        Assert.Equal(HttpStatusCode.OK, (await copy.GetAsync("/api/auth/me")).StatusCode);

        var browser = api.Factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        browser.DefaultRequestHeaders.Add("Cookie", cookie);
        Assert.Equal(HttpStatusCode.NoContent, (await browser.PostAsync("/api/auth/logout", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await copy.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await u.Http.GetAsync("/api/auth/me")).StatusCode); // other sign-ins are untouched
    }

    private async Task<string> SignInCookieAsync(string email)
    {
        var c = api.Factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var res = await c.PostAsJsonAsync("/api/auth/login", new { email, password = Password });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return res.Headers.GetValues("Set-Cookie").Single(h => h.StartsWith("composa.auth=")).Split(';')[0];
    }

    [Fact]
    public async Task A_strangers_wrong_passwords_dont_lock_the_owner_out()
    {
        var u = await api.NewUserAsync();
        await using var proxied = api.Factory.WithWebHostBuilder(b => b.UseSetting("ForwardedHeaders:Enabled", "true"));
        HttpClient From(string ip)
        {
            var c = proxied.CreateClient();
            c.DefaultRequestHeaders.Add("X-Forwarded-For", ip);
            return c;
        }
        var stranger = From("203.0.113.5");
        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await stranger.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = "wrong-password" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await stranger.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await From("198.51.100.7").PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password })).StatusCode);
        // IPv6: the whole /64 counts as one network.
        var v6 = From("2001:db8:1:2::10");
        for (var i = 0; i < 5; i++) await v6.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = "wrong-password" });
        Assert.Equal(HttpStatusCode.Unauthorized, (await From("2001:db8:1:2::99").PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = Password })).StatusCode);
    }

    [Fact]
    public async Task Api_keys_need_the_password_and_die_with_a_password_change()
    {
        var u = await api.NewUserAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/api-keys", new { name = "k", scope = "full", expiresInDays = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/api-keys", new { name = "k", scope = "full", expiresInDays = 1, currentPassword = "wrong-password" })).StatusCode);
        var res = await u.Http.PostAsJsonAsync("/api/auth/api-keys", new { name = "k", scope = "full", expiresInDays = 1, currentPassword = Password });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var key = (await res.Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync($"/api/auth/api-keys/{(string)key["key"]!["id"]!}/rotate", new { graceHours = 0 })).StatusCode);

        var bot = api.Factory.CreateClient();
        bot.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (string)key["token"]!);
        Assert.Equal(HttpStatusCode.OK, (await bot.GetAsync("/api/design-systems")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, await u.StatusAsync(HttpMethod.Put, "/api/auth/me/password", new { currentPassword = Password, newPassword = "brand-new-pass-1" }));
        Assert.Equal(HttpStatusCode.Unauthorized, (await bot.GetAsync("/api/design-systems")).StatusCode);
    }

    [Fact]
    public async Task With_Google_set_up_ownership_only_goes_to_a_verified_email()
    {
        var owner = await api.NewUserAsync(); var heir = await api.NewUserAsync();
        var ds = await owner.CreateDesignSystemAsync();
        var url = $"/api/design-systems/{(string)ds["id"]!}/owner";
        await using var google = api.Factory.WithWebHostBuilder(b => { b.UseSetting("Google:ClientId", "test-client"); b.UseSetting("Google:ClientSecret", "test-secret"); });
        var c = google.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/login", new { email = owner.Email, password = Password })).StatusCode);
        var refused = await c.PutAsJsonAsync(url, new { userId = heir.Id });
        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Contains("isn't verified", await refused.Content.ReadAsStringAsync());
        await api.VerifyEmailAsync(heir.Id);
        Assert.Equal(HttpStatusCode.OK, (await c.PutAsJsonAsync(url, new { userId = heir.Id })).StatusCode);
    }

    [Fact]
    public async Task Guessing_from_many_networks_still_hits_an_account_wide_ceiling()
    {
        var u = await api.NewUserAsync();
        await using var proxied = api.Factory.WithWebHostBuilder(b => b.UseSetting("ForwardedHeaders:Enabled", "true"));
        async Task<HttpStatusCode> Login(int net, string password)
        {
            var c = proxied.CreateClient();
            c.DefaultRequestHeaders.Add("X-Forwarded-For", $"2001:db8:{net:x}::1");
            return (await c.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password })).StatusCode;
        }
        for (var i = 0; i < 51; i++) await Login(i, "wrong-password"); // 51 networks, one guess each
        Assert.Equal(HttpStatusCode.Unauthorized, await Login(999, Password)); // paused for everyone, even with the right password
    }

    [Fact]
    public async Task A_user_can_own_at_most_fifty_design_systems()
    {
        var u = await api.NewUserAsync();
        for (var i = 0; i < 50; i++) await u.CreateDesignSystemAsync($"DS {i}");
        var res = await u.Http.PostAsJsonAsync("/api/design-systems", new { name = "One too many" });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Contains("at most 50", await res.Content.ReadAsStringAsync());
    }
}
