using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Composa.Api.Tests.Support;

namespace Composa.Api.Tests;

[Collection("api")]
public class AuthAndAccessTests(ApiFixture api)
{
    private static string Url(JsonNode ds, string rest = "") => $"/api/design-systems/{(string)ds["id"]!}{rest}";

    [Fact]
    public async Task Register_login_me_logout()
    {
        var c = api.Anonymous();
        var email = $"a-{Guid.NewGuid():N}@Example.test";
        var reg = await c.PostAsJsonAsync("/api/auth/register", new { email = "  " + email + " ", displayName = "Ann", password = "password-123" });
        Assert.Equal(HttpStatusCode.OK, reg.StatusCode);
        var me = (await c.GetFromJsonAsync<JsonNode>("/api/auth/me"))!;
        Assert.Equal(email.ToLowerInvariant(), (string)me["email"]!);

        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsync("/api/auth/logout", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/auth/me")).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/login", new { email, password = "password-123" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Duplicate_email_is_409_and_bad_input_is_400()
    {
        var u = await api.NewUserAsync();
        var c = api.Anonymous();
        Assert.Equal(HttpStatusCode.Conflict, (await c.PostAsJsonAsync("/api/auth/register", new { email = u.Email.ToUpperInvariant(), displayName = "x", password = "password-123" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/auth/register", new { email = "nope", displayName = "x", password = "short" })).StatusCode);
    }

    [Fact]
    public async Task Lockout_after_five_bad_attempts()
    {
        var u = await api.NewUserAsync();
        var c = api.Anonymous();
        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = "wrong-password" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = "correct-horse-1" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/login", new { email = "nobody@example.test", password = "correct-horse-1" })).StatusCode);
    }

    [Fact]
    public async Task Parallel_bad_attempts_still_lock_the_account()
    {
        var u = await api.NewUserAsync();
        var c = api.Anonymous();
        await Task.WhenAll(Enumerable.Range(0, 10).Select(_ => c.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = "wrong-password" })));
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/login", new { email = u.Email, password = "correct-horse-1" })).StatusCode);
    }

    [Fact]
    public async Task Cross_site_state_change_is_blocked()
    {
        var u = await api.NewUserAsync();
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/design-systems") { Content = JsonContent.Create(new { name = "x" }) };
        req.Headers.Add("Sec-Fetch-Site", "same-site");
        req.Headers.Add("Origin", "http://localhost:9999");
        Assert.Equal(HttpStatusCode.Forbidden, (await u.Http.SendAsync(req)).StatusCode);
        var ok = new HttpRequestMessage(HttpMethod.Post, "/api/design-systems") { Content = JsonContent.Create(new { name = "x" }) };
        ok.Headers.Add("Sec-Fetch-Site", "same-origin");
        Assert.Equal(HttpStatusCode.Created, (await u.Http.SendAsync(ok)).StatusCode);
    }

    [Fact]
    public async Task User_search_excludes_caller_and_needs_two_chars()
    {
        var a = await api.NewUserAsync("zqsearch");
        var b = await api.NewUserAsync("zqsearch");
        var hits = (await a.Http.GetFromJsonAsync<JsonArray>("/api/users?query=zqsearch"))!;
        Assert.Contains(hits, h => (string)h!["id"]! == b.Id.ToString());
        Assert.DoesNotContain(hits, h => (string)h!["id"]! == a.Id.ToString());
        Assert.All(hits, h => Assert.Null(h!["email"]?.GetValue<string>())); // a name search never shows emails
        Assert.Empty((await a.Http.GetFromJsonAsync<JsonArray>("/api/users?query=z"))!);
        // Emails match only in full, and then the email is shown; part of one finds nobody.
        var full = (await a.Http.GetFromJsonAsync<JsonArray>($"/api/users?query={Uri.EscapeDataString(b.Email.ToUpperInvariant())}"))!;
        Assert.Equal(b.Email, (string)full.Single()!["email"]!);
        Assert.False((bool)full.Single()!["emailVerified"]!);
        Assert.Empty((await a.Http.GetFromJsonAsync<JsonArray>($"/api/users?query={Uri.EscapeDataString(b.Email[..^3])}"))!);
    }

    [Fact]
    public async Task Access_matrix()
    {
        var owner = await api.NewUserAsync("owner"); var editor = await api.NewUserAsync("editor"); var viewer = await api.NewUserAsync("viewer");
        var reader = await api.NewUserAsync("reader"); var third = await api.NewUserAsync("third");
        var anon = api.Anonymous();

        var ds = await owner.CreateDesignSystemAsync();
        Assert.Equal(HttpStatusCode.OK, await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{editor.Id}"), new { role = "editor" }));
        Assert.Equal(HttpStatusCode.OK, await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{viewer.Id}"), new { role = "viewer" }));
        Assert.Equal(HttpStatusCode.BadRequest, await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{owner.Id}"), new { role = "editor" }));

        // Private and never published: only owner, editor and viewer can see it.
        var unrelated = await api.NewUserAsync("unrelated");
        foreach (var rest in new[] { "", "/draft/tokens", "/releases", "/members" })
            Assert.Equal(HttpStatusCode.NotFound, await unrelated.StatusAsync(HttpMethod.Get, Url(ds, rest)));
        Assert.Equal(HttpStatusCode.NotFound, await unrelated.StatusAsync(HttpMethod.Delete, Url(ds)));

        // Publish and open to all signed-in users: reader appears.
        Assert.Equal(HttpStatusCode.Created, await owner.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "v1" }));
        Assert.Equal(HttpStatusCode.OK, await owner.StatusAsync(HttpMethod.Put, Url(ds, "/visibility"), new { visibility = "allUsers" }));

        async Task<HttpStatusCode[]> Run(TestUser u)
        {
            var tokens = await owner.GetJsonAsync(Url(ds, "/draft/tokens"));
            return
            [
                await u.StatusAsync(HttpMethod.Get, Url(ds, "/draft/tokens")),
                await u.StatusAsync(HttpMethod.Put, Url(ds, "/draft/tokens"), new { document = tokens["document"], version = (int)tokens["version"]! }),
                await u.StatusAsync(HttpMethod.Get, Url(ds, "/releases")),
                await u.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{third.Id}"), new { role = "viewer" }),
                await u.StatusAsync(HttpMethod.Delete, Url(ds)),
            ];
        }
        const HttpStatusCode Ok = HttpStatusCode.OK, Forbidden = HttpStatusCode.Forbidden;
        Assert.Equal([Forbidden, Forbidden, Ok, Forbidden, Forbidden], await Run(reader));
        Assert.Equal([Forbidden, Forbidden, Ok, Forbidden, Forbidden], await Run(viewer));
        // Anyone who can read an open design system sees who is in; only members see their emails.
        var seenByViewer = (await viewer.Http.GetFromJsonAsync<JsonArray>(Url(ds, "/members")))!;
        var seenByReader = (await reader.Http.GetFromJsonAsync<JsonArray>(Url(ds, "/members")))!;
        Assert.Equal(seenByViewer.Select(m => (string)m!["userId"]!), seenByReader.Select(m => (string)m!["userId"]!));
        Assert.All(seenByViewer, m => Assert.Contains("@", (string)m!["email"]!));
        Assert.All(seenByReader, m => Assert.Null(m!["email"]));
        Assert.Equal([Ok, Ok, Ok, Forbidden, Forbidden], await Run(editor));
        Assert.Equal(HttpStatusCode.OK, await reader.StatusAsync(HttpMethod.Get, Url(ds)));
        Assert.Equal("reader", (string)(await reader.GetJsonAsync(Url(ds)))["myRole"]!);

        var anonymous = new[] { "", "/draft/tokens", "/releases", "/members", "/activity", "/draft/export.zip" };
        foreach (var rest in anonymous)
            Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync(Url(ds, rest))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.DeleteAsync(Url(ds))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/design-systems")).StatusCode);

        Assert.Equal([Ok, Ok, Ok, Ok, HttpStatusCode.NoContent], await Run(owner)); // last request deletes it
        Assert.Equal(HttpStatusCode.NotFound, await owner.StatusAsync(HttpMethod.Get, Url(ds)));
    }

    [Fact]
    public async Task Owner_can_transfer_ownership_and_stays_on_as_editor()
    {
        var owner = await api.NewUserAsync(); var editor = await api.NewUserAsync(); var outsider = await api.NewUserAsync();
        var ds = await owner.CreateDesignSystemAsync();
        Assert.Equal(HttpStatusCode.OK, await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{editor.Id}"), new { role = "editor" }));

        Assert.Equal(HttpStatusCode.Forbidden, await editor.StatusAsync(HttpMethod.Put, Url(ds, "/owner"), new { userId = editor.Id }));
        Assert.Equal(HttpStatusCode.BadRequest, await owner.StatusAsync(HttpMethod.Put, Url(ds, "/owner"), new { userId = owner.Id }));
        Assert.Equal(HttpStatusCode.NotFound, await owner.StatusAsync(HttpMethod.Put, Url(ds, "/owner"), new { userId = Guid.NewGuid() }));

        Assert.Equal(HttpStatusCode.OK, await owner.StatusAsync(HttpMethod.Put, Url(ds, "/owner"), new { userId = editor.Id }));
        Assert.Equal("owner", (string)(await editor.GetJsonAsync(Url(ds)))["myRole"]!);
        Assert.Equal("editor", (string)(await owner.GetJsonAsync(Url(ds)))["myRole"]!);
        var members = (await editor.Http.GetFromJsonAsync<JsonArray>(Url(ds, "/members")))!;
        Assert.Equal([owner.Id.ToString()], members.Select(m => (string)m!["userId"]!).ToArray()); // new owner's member row is gone
        Assert.Equal("editor", (string)members.Single()!["role"]!);

        // Owner-only actions now belong to the new owner.
        Assert.Equal(HttpStatusCode.Forbidden, await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{outsider.Id}"), new { role = "viewer" }));
        Assert.Equal(HttpStatusCode.Forbidden, await owner.StatusAsync(HttpMethod.Put, Url(ds, "/owner"), new { userId = owner.Id }));
        Assert.Equal(HttpStatusCode.OK, await editor.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{outsider.Id}"), new { role = "viewer" }));
        Assert.Contains((await editor.Http.GetFromJsonAsync<JsonArray>(Url(ds, "/activity")))!, a => (string)a!["action"]! == "ownership.transfer");
        Assert.Single((await editor.Http.GetFromJsonAsync<JsonArray>("/api/design-systems?scope=mine"))!, d => (string)d!["id"]! == (string)ds["id"]! && (string)d["myRole"]! == "owner");
    }

    [Fact]
    public async Task Reader_only_exists_once_something_is_published()
    {
        var owner = await api.NewUserAsync(); var other = await api.NewUserAsync();
        var ds = await owner.CreateDesignSystemAsync();
        await owner.StatusAsync(HttpMethod.Put, Url(ds, "/visibility"), new { visibility = "allUsers" });
        Assert.Equal(HttpStatusCode.NotFound, await other.StatusAsync(HttpMethod.Get, Url(ds)));
        Assert.Equal(HttpStatusCode.NotFound, await other.StatusAsync(HttpMethod.Get, Url(ds, "/releases")));
        async Task<bool> In(TestUser u, string scope) =>
            (await u.Http.GetFromJsonAsync<JsonArray>($"/api/design-systems?scope={scope}"))!.Any(d => (string)d!["id"]! == (string)ds["id"]!);
        Assert.False(await In(other, "public"));

        await owner.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "first" });
        Assert.Equal(HttpStatusCode.OK, await other.StatusAsync(HttpMethod.Get, Url(ds)));
        // Open to everyone but not added to it: the public feed, not "shared with me".
        Assert.True(await In(other, "public"));
        Assert.Empty((await other.Http.GetFromJsonAsync<JsonArray>("/api/design-systems?scope=shared"))!);
        Assert.False(await In(owner, "public"));

        // Once added as a viewer it is shared with them instead.
        await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{other.Id}"), new { role = "viewer" });
        Assert.True(await In(other, "shared"));
        Assert.False(await In(other, "public"));
        Assert.Empty((await other.Http.GetFromJsonAsync<JsonArray>("/api/design-systems?scope=mine"))!);
        Assert.Single((await owner.Http.GetFromJsonAsync<JsonArray>("/api/design-systems?scope=mine"))!, d => (string)d!["id"]! == (string)ds["id"]!);
    }

    [Fact]
    public async Task Non_json_bodies_are_rejected()
    {
        var u = await api.NewUserAsync();
        var res = await u.Http.PostAsync("/api/design-systems", new StringContent("{\"name\":\"x\"}", System.Text.Encoding.UTF8, "text/plain"));
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, res.StatusCode);
    }
}
