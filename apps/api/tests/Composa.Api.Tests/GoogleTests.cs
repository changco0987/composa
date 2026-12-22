using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Composa.Api.Modules.Identity;
using Composa.Api.Tests.Support;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;

namespace Composa.Api.Tests;

/// <summary>"Continue with Google" end to end through the real ASP.NET handler, with Google's token and userinfo endpoints faked.</summary>
[Collection("api")]
public class GoogleTests(ApiFixture api)
{
    private const string Password = "correct-horse-1";
    private static WebApplicationFactory<Program>? _google;
    private WebApplicationFactory<Program> Google => _google ??= api.Factory.WithWebHostBuilder(b =>
    {
        b.UseSetting("Google:ClientId", "test-client");
        b.UseSetting("Google:ClientSecret", "test-secret");
        b.ConfigureTestServices(s => s.Configure<GoogleOptions>(GoogleDefaults.AuthenticationScheme, o => o.BackchannelHttpHandler = new FakeGoogle()));
    });

    private HttpClient Client() => Google.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true, AllowAutoRedirect = false });

    /// <summary>The "code" Google would hand back; the fake turns it into this identity.</summary>
    private static string Identity(string sub, string email, bool verified = true, string name = "Grace Google") =>
        Convert.ToHexString(JsonSerializer.SerializeToUtf8Bytes(new { sub, email, email_verified = verified, name }));

    private static string NewSub() => "g" + Guid.NewGuid().ToString("N");
    private static string NewEmail() => $"g-{Guid.NewGuid():N}@example.test";

    private static async Task<string> StateFromStart(HttpClient c, string query)
    {
        var start = await c.GetAsync("/api/auth/google" + query);
        Assert.Equal(HttpStatusCode.Redirect, start.StatusCode);
        var loc = start.Headers.Location!;
        Assert.StartsWith("https://accounts.google.com/", loc.AbsoluteUri);
        var q = QueryHelpers.ParseQuery(loc.Query);
        Assert.Equal("http://localhost/api/auth/signin-google", q["redirect_uri"].ToString());
        Assert.Equal("S256", q["code_challenge_method"].ToString());
        return q["state"].ToString();
    }

    /// <summary>Start, "approve" at Google, come back: returns where Composa sends the browser.</summary>
    private static async Task<string> FlowAsync(HttpClient c, string code, string query = "")
    {
        var state = await StateFromStart(c, query);
        var back = await c.GetAsync($"/api/auth/signin-google?code={code}&state={Uri.EscapeDataString(state)}");
        Assert.Equal(HttpStatusCode.Redirect, back.StatusCode);
        return back.Headers.Location!.OriginalString;
    }

    private static async Task<JsonNode> MeAsync(HttpClient c) => (await c.GetFromJsonAsync<JsonNode>("/api/auth/me"))!;

    private async Task<(HttpClient C, string Email)> PasswordUserAsync()
    {
        var c = Client();
        var email = NewEmail();
        (await c.PostAsJsonAsync("/api/auth/register", new { email, displayName = "Pat", password = Password })).EnsureSuccessStatusCode();
        return (c, email);
    }

    private static async Task ConnectAsync(HttpClient c, string sub, string email)
    {
        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsJsonAsync("/api/auth/me/google/connect", new { password = Password })).StatusCode);
        Assert.Equal("/account/settings?google=connected", await FlowAsync(c, Identity(sub, email), "?intent=connect"));
    }

    [Fact]
    public async Task Hidden_when_not_configured()
    {
        var c = api.Anonymous();
        Assert.False((bool)(await c.GetFromJsonAsync<JsonNode>("/api/auth/providers"))!["google"]!);
        Assert.Equal(HttpStatusCode.NotFound, (await c.GetAsync("/api/auth/google")).StatusCode);
    }

    [Fact]
    public async Task New_account_then_signs_in_again_by_google_id_even_after_an_email_change_at_google()
    {
        var c = Client();
        Assert.True((bool)(await c.GetFromJsonAsync<JsonNode>("/api/auth/providers"))!["google"]!);
        var sub = NewSub(); var email = NewEmail();
        Assert.Equal("/ds/abc?tab=1", await FlowAsync(c, Identity(sub, email.ToUpperInvariant()), "?returnTo=" + Uri.EscapeDataString("/ds/abc?tab=1")));
        var me = await MeAsync(c);
        Assert.Equal(email, (string)me["email"]!);
        Assert.Equal("Grace Google", (string)me["displayName"]!);
        Assert.False((bool)me["hasPassword"]!);
        Assert.True((bool)me["googleConnected"]!);

        var again = Client();
        Assert.Equal("/", await FlowAsync(again, Identity(sub, NewEmail())));
        Assert.Equal((string)me["id"]!, (string)(await MeAsync(again))["id"]!);
        // No password to guess: password sign-in never works for it.
        Assert.Equal(HttpStatusCode.Unauthorized, (await Client().PostAsJsonAsync("/api/auth/login", new { email, password = "" })).StatusCode);
    }

    [Fact]
    public async Task Unverified_email_and_an_existing_account_email_are_refused()
    {
        Assert.Equal("/login?error=google-unverified", await FlowAsync(Client(), Identity(NewSub(), NewEmail(), verified: false)));
        var (owner, email) = await PasswordUserAsync();
        var c = Client();
        Assert.Equal("/login?error=google-email-taken", await FlowAsync(c, Identity(NewSub(), email)));
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/auth/me")).StatusCode);
        Assert.False((bool)(await MeAsync(owner))["googleConnected"]!);
    }

    [Fact]
    public async Task Connect_needs_the_password_then_signs_in_and_disconnects()
    {
        var (u, email) = await PasswordUserAsync();
        var sub = NewSub();
        // Without the password step first, the connect flow doesn't start.
        var bare = await u.GetAsync("/api/auth/google?intent=connect");
        Assert.Equal("/account/settings?google=expired", bare.Headers.Location!.OriginalString);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.PostAsJsonAsync("/api/auth/me/google/connect", new { password = "wrong" })).StatusCode);
        await ConnectAsync(u, sub, "other-" + email);
        Assert.True((bool)(await MeAsync(u))["googleConnected"]!);

        var c = Client();
        Assert.Equal("/", await FlowAsync(c, Identity(sub, NewEmail())));
        Assert.Equal(email, (string)(await MeAsync(c))["email"]!);

        // One Google account, one Composa account.
        var (v, _) = await PasswordUserAsync();
        Assert.Equal(HttpStatusCode.NoContent, (await v.PostAsJsonAsync("/api/auth/me/google/connect", new { password = Password })).StatusCode);
        Assert.Equal("/account/settings?google=in-use", await FlowAsync(v, Identity(sub, NewEmail()), "?intent=connect"));

        Assert.Equal(HttpStatusCode.NoContent, (await u.DeleteAsync("/api/auth/me/google")).StatusCode);
        Assert.False((bool)(await MeAsync(u))["googleConnected"]!);
        Assert.Equal("/login?error=google-email-taken", await FlowAsync(Client(), Identity(sub, email)));
    }

    [Fact]
    public async Task Two_factor_is_still_asked_after_google()
    {
        var (u, email) = await PasswordUserAsync();
        var sub = NewSub();
        await ConnectAsync(u, sub, email);
        var setup = (await (await u.PostAsJsonAsync("/api/auth/me/two-factor/setup", new { password = Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        var secret = SecurityTests.FromBase32((string)setup["secret"]!);
        var step = Totp.StepAt(DateTime.UtcNow);
        Assert.Equal(HttpStatusCode.OK, (await u.PostAsJsonAsync("/api/auth/me/two-factor/enable", new { code = Totp.Code(secret, step) })).StatusCode);

        var c = Client();
        Assert.Equal("/login?step=two-factor&returnTo=%2Fds%2Fx", await FlowAsync(c, Identity(sub, email), "?returnTo=/ds/x"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/login/two-factor", new { code = Totp.Code(secret, step + 1) })).StatusCode);
        Assert.Equal(email, (string)(await MeAsync(c))["email"]!);
    }

    [Fact]
    public async Task A_google_only_account_proves_google_again_to_set_its_first_password()
    {
        var c = Client();
        var sub = NewSub(); var email = NewEmail();
        await FlowAsync(c, Identity(sub, email));
        Assert.Equal(HttpStatusCode.BadRequest, (await c.DeleteAsync("/api/auth/me/google")).StatusCode); // would leave no way in
        var setup = await c.PostAsJsonAsync("/api/auth/me/two-factor/setup", new { password = "" });
        Assert.Equal(HttpStatusCode.BadRequest, setup.StatusCode);
        Assert.Contains("no password yet", await setup.Content.ReadAsStringAsync());
        var set = new { currentPassword = "", newPassword = "brand-new-pass-1" };
        var tooShort = new { currentPassword = "", newPassword = "short" };
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PutAsJsonAsync("/api/auth/me/password", set)).StatusCode);

        Assert.Equal("/account/settings?google=wrong-account", await FlowAsync(c, Identity(NewSub(), email), "?intent=reauth"));
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PutAsJsonAsync("/api/auth/me/password", set)).StatusCode);
        Assert.Equal("/account/settings?google=confirmed", await FlowAsync(c, Identity(sub, email), "?intent=reauth"));
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PutAsJsonAsync("/api/auth/me/password", tooShort)).StatusCode); // keeps the confirmation
        Assert.Equal(HttpStatusCode.NoContent, (await c.PutAsJsonAsync("/api/auth/me/password", set)).StatusCode);
        Assert.True((bool)(await MeAsync(c))["hasPassword"]!);
        Assert.Equal(HttpStatusCode.OK, (await Client().PostAsJsonAsync("/api/auth/login", new { email, password = "brand-new-pass-1" })).StatusCode);
    }

    [Fact]
    public async Task Return_address_must_be_on_this_site_and_a_forged_or_cancelled_callback_signs_nobody_in()
    {
        foreach (var evil in new[] { "//evil.example/x", "https://evil.example", "/\\evil.example", "javascript:alert(1)", "/\t/evil.example", "/\n/evil.example" })
            Assert.Equal("/", await FlowAsync(Client(), Identity(NewSub(), NewEmail()), "?returnTo=" + Uri.EscapeDataString(evil)));

        var c = Client();
        var state = await StateFromStart(c, "");
        var forged = await c.GetAsync($"/api/auth/signin-google?code={Identity(NewSub(), NewEmail())}&state=not-the-state");
        Assert.Equal("/login?error=google-failed", forged.Headers.Location!.OriginalString);
        // The right state from another browser (no correlation cookie) fails too.
        var other = await Client().GetAsync($"/api/auth/signin-google?code={Identity(NewSub(), NewEmail())}&state={Uri.EscapeDataString(state)}");
        Assert.Equal("/login?error=google-failed", other.Headers.Location!.OriginalString);
        var cancelled = await c.GetAsync($"/api/auth/signin-google?error=access_denied&state={Uri.EscapeDataString(state)}");
        Assert.Equal("/login?error=google-cancelled", cancelled.Headers.Location!.OriginalString);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/auth/me")).StatusCode);
    }

    /// <summary>Google's token endpoint hands the code back as the access token; userinfo decodes it into the identity.</summary>
    private sealed class FakeGoogle : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            var url = r.RequestUri!.GetLeftPart(UriPartial.Path);
            if (url == GoogleDefaults.TokenEndpoint)
            {
                var form = QueryHelpers.ParseQuery(await r.Content!.ReadAsStringAsync(ct));
                Assert.Equal("test-secret", form["client_secret"].ToString());
                Assert.False(string.IsNullOrEmpty(form["code_verifier"]));
                return Json(JsonSerializer.Serialize(new { access_token = form["code"].ToString(), token_type = "Bearer", expires_in = 3600 }));
            }
            if (url == GoogleDefaults.UserInformationEndpoint)
                return Json(Encoding.UTF8.GetString(Convert.FromHexString(r.Headers.Authorization!.Parameter!)));
            return new HttpResponseMessage(HttpStatusCode.NotFound);
        }

        private static HttpResponseMessage Json(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
    }
}
