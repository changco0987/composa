using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Composa.Api.Tests.Support;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace Composa.Api.Tests;

[Collection("api")]
public class AccountAndPresenceTests(ApiFixture api)
{
    private const string Password = "correct-horse-1";
    private static string Url(JsonNode ds, string rest = "") => $"/api/design-systems/{(string)ds["id"]!}{rest}";
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];

    private async Task<HttpClient> SignInAsync(string email, string password = Password, WebApplicationFactory<Program>? factory = null)
    {
        var c = (factory ?? api.Factory).CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true, AllowAutoRedirect = false });
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/login", new { email, password })).StatusCode);
        return c;
    }

    private static async Task<HttpStatusCode> Me(HttpClient c) => (await c.GetAsync("/api/auth/me")).StatusCode;

    [Fact]
    public async Task Profile_email_password_and_sign_out_everywhere()
    {
        var u = await api.NewUserAsync("Pat"); var other = await api.NewUserAsync();

        var patched = (await (await u.Http.PatchAsJsonAsync("/api/auth/me", new { displayName = "  Patricia ", showPresence = false })).Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.Equal("Patricia", (string)patched["displayName"]!);
        Assert.False((bool)patched["showPresence"]!);
        Assert.Equal(HttpStatusCode.BadRequest, await u.StatusAsync(HttpMethod.Patch, "/api/auth/me", new { displayName = " " }));

        // Email: needs the current password, a valid address and one nobody else uses.
        var newEmail = $"pat-{Guid.NewGuid():N}@example.test";
        Assert.Equal(HttpStatusCode.BadRequest, await u.StatusAsync(HttpMethod.Put, "/api/auth/me/email", new { email = newEmail, currentPassword = "wrong-password" }));
        Assert.Equal(HttpStatusCode.BadRequest, await u.StatusAsync(HttpMethod.Put, "/api/auth/me/email", new { email = "nope", currentPassword = Password }));
        Assert.Equal(HttpStatusCode.Conflict, await u.StatusAsync(HttpMethod.Put, "/api/auth/me/email", new { email = other.Email, currentPassword = Password }));
        Assert.Equal(HttpStatusCode.OK, await u.StatusAsync(HttpMethod.Put, "/api/auth/me/email", new { email = newEmail.ToUpperInvariant(), currentPassword = Password }));
        Assert.Equal(newEmail, (string)(await u.GetJsonAsync("/api/auth/me"))["email"]!);

        // Sign out everywhere else: the other browser is out, this one stays in.
        var laptop = await SignInAsync(newEmail);
        Assert.Equal(HttpStatusCode.NoContent, await u.StatusAsync(HttpMethod.Post, "/api/auth/me/sign-out-others"));
        Assert.Equal(HttpStatusCode.OK, await Me(u.Http));
        Assert.Equal(HttpStatusCode.Unauthorized, await Me(laptop));

        // Password change ends other sessions too.
        var phone = await SignInAsync(newEmail);
        Assert.Equal(HttpStatusCode.BadRequest, await u.StatusAsync(HttpMethod.Put, "/api/auth/me/password", new { currentPassword = "wrong-password", newPassword = "brand-new-pass-1" }));
        Assert.Equal(HttpStatusCode.BadRequest, await u.StatusAsync(HttpMethod.Put, "/api/auth/me/password", new { currentPassword = Password, newPassword = "short" }));
        Assert.Equal(HttpStatusCode.NoContent, await u.StatusAsync(HttpMethod.Put, "/api/auth/me/password", new { currentPassword = Password, newPassword = "brand-new-pass-1" }));
        Assert.Equal(HttpStatusCode.OK, await Me(u.Http));
        Assert.Equal(HttpStatusCode.Unauthorized, await Me(phone));
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Anonymous().PostAsJsonAsync("/api/auth/login", new { email = newEmail, password = Password })).StatusCode);
        await SignInAsync(newEmail, "brand-new-pass-1");
    }

    [Fact]
    public async Task Account_settings_refuse_api_keys()
    {
        var u = await api.NewUserAsync();
        var key = (await (await u.Http.PostAsJsonAsync("/api/auth/api-keys", new { name = "k", scope = "full", expiresInDays = 1, currentPassword = ApiFixture.Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        var bot = api.Factory.CreateClient();
        bot.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (string)key["token"]!);
        Assert.Equal(HttpStatusCode.OK, (await bot.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await bot.PatchAsJsonAsync("/api/auth/me", new { displayName = "pwned" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await bot.PutAsJsonAsync("/api/auth/me/password", new { currentPassword = Password, newPassword = "brand-new-pass-1" })).StatusCode);
    }

    [Fact]
    public async Task Avatar_upload_view_and_remove()
    {
        var u = await api.NewUserAsync(); var viewer = await api.NewUserAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PutAsync("/api/auth/me/avatar", Form("<svg onload=alert(1)>"u8.ToArray(), "a.png"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PutAsync("/api/auth/me/avatar", Form([.. Png, .. new byte[600 * 1024]], "big.png"))).StatusCode);

        var res = await u.Http.PutAsync("/api/auth/me/avatar", Form(Png, "me.png"));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.NotNull((long?)(await res.Content.ReadFromJsonAsync<JsonNode>())!["avatarVersion"]);

        var img = await viewer.Http.GetAsync($"/api/users/{u.Id}/avatar");
        Assert.Equal(HttpStatusCode.OK, img.StatusCode);
        Assert.Equal("image/png", img.Content.Headers.ContentType!.MediaType);
        Assert.Equal(Png, await img.Content.ReadAsByteArrayAsync());
        Assert.Contains("immutable", img.Headers.CacheControl!.ToString());
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Anonymous().GetAsync($"/api/users/{u.Id}/avatar")).StatusCode);

        // Members list carries the version so other people's pictures refresh.
        var ds = await viewer.CreateDesignSystemAsync();
        await viewer.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{u.Id}"), new { role = "viewer" });
        Assert.NotNull((long?)(await viewer.Http.GetFromJsonAsync<JsonArray>(Url(ds, "/members")))!.Single()!["avatarVersion"]);

        Assert.Null((long?)(await (await u.Http.DeleteAsync("/api/auth/me/avatar")).Content.ReadFromJsonAsync<JsonNode>())!["avatarVersion"]);
        Assert.Equal(HttpStatusCode.NotFound, (await viewer.Http.GetAsync($"/api/users/{u.Id}/avatar")).StatusCode);
    }

    private static MultipartFormDataContent Form(byte[] bytes, string name)
    {
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("image/png"); // the claimed type is ignored; the bytes decide
        return new MultipartFormDataContent { { file, "file", name } };
    }

    [Fact]
    public async Task Delete_account_needs_password_and_no_owned_design_systems()
    {
        var owner = await api.NewUserAsync(); var member = await api.NewUserAsync();
        var ds = await owner.CreateDesignSystemAsync();
        await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{member.Id}"), new { role = "editor" });

        Assert.Equal(HttpStatusCode.Conflict, await owner.StatusAsync(HttpMethod.Post, "/api/auth/me/delete", new { currentPassword = Password }));
        Assert.Equal(HttpStatusCode.OK, await Me(owner.Http)); // refused deletion is rolled back
        Assert.Equal(HttpStatusCode.BadRequest, await member.StatusAsync(HttpMethod.Post, "/api/auth/me/delete", new { currentPassword = "wrong-password" }));
        Assert.Equal(HttpStatusCode.NoContent, await member.StatusAsync(HttpMethod.Post, "/api/auth/me/delete", new { currentPassword = Password }));

        Assert.Equal(HttpStatusCode.Unauthorized, await Me(member.Http));
        Assert.Empty((await owner.Http.GetFromJsonAsync<JsonArray>(Url(ds, "/members")))!);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Anonymous().PostAsJsonAsync("/api/auth/login", new { email = member.Email, password = Password })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, await owner.StatusAsync(HttpMethod.Put, Url(ds, "/owner"), new { userId = member.Id }));
    }

    [Fact]
    public async Task Publishing_an_unchanged_draft_is_refused()
    {
        var u = await api.NewUserAsync();
        var ds = await u.CreateDesignSystemAsync();
        Assert.Equal(HttpStatusCode.Created, await u.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "v1" }));
        Assert.Equal(HttpStatusCode.Conflict, await u.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "again" }));
        Assert.Equal(HttpStatusCode.OK, await u.StatusAsync(HttpMethod.Patch, Url(ds), new { name = "Renamed", version = (int)(await u.GetJsonAsync(Url(ds)))["version"]! }));
        Assert.Equal(HttpStatusCode.Created, await u.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "v2" }));
    }

    private sealed class ManualClock : TimeProvider
    {
        public DateTimeOffset Now = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    [Fact]
    public async Task Presence_lists_others_here_now()
    {
        var clock = new ManualClock();
        using var factory = api.Factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<TimeProvider>(clock)));
        async Task<(HttpClient C, Guid Id)> NewUser(string name)
        {
            var c = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true, AllowAutoRedirect = false });
            var res = await c.PostAsJsonAsync("/api/auth/register", new { email = $"{name}-{Guid.NewGuid():N}@example.test", displayName = name, password = Password });
            return (c, Guid.Parse((string)(await res.Content.ReadFromJsonAsync<JsonNode>())!["id"]!));
        }
        var (owner, _) = await NewUser("Owner"); var (editor, editorId) = await NewUser("Editor"); var (outsider, _) = await NewUser("Outsider");
        var created = await owner.PostAsJsonAsync("/api/design-systems", new { name = "Live" });
        var ds = (await created.Content.ReadFromJsonAsync<JsonNode>())!;
        await owner.PutAsJsonAsync(Url(ds, $"/members/{editorId}"), new { role = "editor" });

        async Task<JsonArray> Ping(HttpClient c, string section)
        {
            var res = await c.PostAsJsonAsync(Url(ds, "/presence"), new { section });
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            return (await res.Content.ReadFromJsonAsync<JsonArray>())!;
        }

        Assert.Empty(await Ping(owner, "tokens"));
        var seen = Assert.Single(await Ping(editor, "components"));
        Assert.Equal(("Owner", "tokens"), ((string)seen!["displayName"]!, (string)seen["section"]!));
        Assert.Equal("components", (string)Assert.Single(await Ping(owner, "tokens"))!["section"]!);

        Assert.Equal(HttpStatusCode.NotFound, (await outsider.PostAsJsonAsync(Url(ds, "/presence"), new { section = "tokens" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(Url(ds, "/presence"), new { section = "Tokens<script>" })).StatusCode);

        // Leaving removes you at once; silence removes you after the time-to-live.
        Assert.Equal(HttpStatusCode.NoContent, (await editor.DeleteAsync(Url(ds, "/presence"))).StatusCode);
        Assert.Empty(await Ping(owner, "tokens"));
        await Ping(editor, "docs");
        clock.Now += TimeSpan.FromSeconds(50);
        Assert.Empty(await Ping(owner, "tokens"));

        // Hidden users are not listed.
        await editor.PatchAsJsonAsync("/api/auth/me", new { showPresence = false });
        await Ping(editor, "docs");
        Assert.Empty(await Ping(owner, "tokens"));
    }
}
