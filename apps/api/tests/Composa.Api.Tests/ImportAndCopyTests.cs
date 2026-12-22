using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Composa.Api.Tests.Support;

namespace Composa.Api.Tests;

[Collection("api")]
public class ImportAndCopyTests(ApiFixture api)
{
    private static string Url(JsonNode ds, string rest = "") => $"/api/design-systems/{(string)ds["id"]!}{rest}";

    private static async Task<JsonNode> Json(HttpResponseMessage res, HttpStatusCode expected)
    {
        Assert.Equal(expected, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonNode>())!;
    }

    // 1×1 PNG
    private static readonly byte[] Png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");

    /// <summary>The Workify fixture plus a logo and some files the format doesn't use.</summary>
    private static byte[] ZipWithExtra() =>
        Zips.Make(Directory.EnumerateFiles(Zips.FixtureDir, "*", SearchOption.AllDirectories)
            .Select(f => (Path.GetRelativePath(Zips.FixtureDir, f).Replace('\\', '/'), File.ReadAllBytes(f)))
            .Append(("assets/Logos/logo.png", Png))
            .Append(("notes/todo.txt", "x"u8.ToArray())).Append(("components/Button/thumb.png", new byte[] { 1 })));

    [Fact]
    public async Task Preview_creates_nothing_and_lists_ignored_files()
    {
        var u = await api.NewUserAsync();
        var before = (await u.Http.GetFromJsonAsync<JsonArray>("/api/design-systems?scope=mine"))!.Count;
        var p = await Json(await u.UploadAsync("/api/design-systems/import/preview", ZipWithExtra(), "workify.zip"), HttpStatusCode.OK);
        Assert.False(string.IsNullOrWhiteSpace((string?)p["name"]));
        Assert.True(p["snapshot"]!["components"]!.AsArray().Count > 5);
        Assert.Equal(64, ((string)p["snapshot"]!["assets"]!.AsArray().Single()!["sha256"]!).Length);
        Assert.Equal(["assets/Logos/README.md", "components/Button/thumb.png", "notes/todo.txt"], p["ignored"]!.AsArray().Select(x => (string)x!).Order().ToArray());
        Assert.Equal(before, (await u.Http.GetFromJsonAsync<JsonArray>("/api/design-systems?scope=mine"))!.Count);

        Assert.Equal(HttpStatusCode.BadRequest, (await u.UploadAsync("/api/design-systems/import/preview", "not a zip"u8.ToArray(), "x.zip")).StatusCode);
    }

    [Fact]
    public async Task Import_takes_a_chosen_name()
    {
        var u = await api.NewUserAsync();
        var ds = await Json(await u.UploadAsync("/api/design-systems/import", Zips.Fixture(), "x.zip", ("name", "  Renamed on import ")), HttpStatusCode.Created);
        Assert.Equal("Renamed on import", (string)ds["name"]!);
    }

    [Fact]
    public async Task Import_into_draft_replaces_content_but_keeps_name_and_needs_editor()
    {
        var owner = await api.NewUserAsync(); var viewer = await api.NewUserAsync();
        var ds = await owner.CreateDesignSystemAsync("Keeps its name");
        await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{viewer.Id}"), new { role = "viewer" });

        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.UploadAsync(Url(ds, "/draft/import"), Zips.Fixture(), "x.zip")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await owner.UploadAsync(Url(ds, "/draft/import"), ZipWithExtra(), "x.zip")).StatusCode);

        var snap = await owner.GetJsonAsync(Url(ds, "/draft/snapshot"));
        Assert.Equal("Keeps its name", (string)snap["name"]!);
        Assert.True(snap["components"]!.AsArray().Count > 5);
        var aid = (string)(await owner.GetJsonAsync(Url(ds, "/draft/assets"))).AsArray().Single()!["id"]!;
        Assert.Equal(Png, await owner.Http.GetByteArrayAsync(Url(ds, $"/draft/assets/{aid}/content")));
        Assert.Contains("draft.import", (await owner.GetJsonAsync(Url(ds, "/activity"))).ToJsonString());
    }

    [Fact]
    public async Task Copy_needs_editor_for_the_draft_but_not_for_a_release()
    {
        var owner = await api.NewUserAsync(); var viewer = await api.NewUserAsync(); var stranger = await api.NewUserAsync();
        var src = await Json(await owner.ImportAsync(ZipWithExtra()), HttpStatusCode.Created);
        await owner.StatusAsync(HttpMethod.Put, Url(src, $"/members/{viewer.Id}"), new { role = "viewer" });
        await owner.StatusAsync(HttpMethod.Post, Url(src, "/releases"), new { notes = "v1" });

        Assert.Equal(HttpStatusCode.Forbidden, await viewer.StatusAsync(HttpMethod.Post, Url(src, "/copy"), new { }));
        Assert.Equal(HttpStatusCode.NotFound, await stranger.StatusAsync(HttpMethod.Post, Url(src, "/copy"), new { release = 1 }));
        Assert.Equal(HttpStatusCode.NotFound, await viewer.StatusAsync(HttpMethod.Post, Url(src, "/copy"), new { release = 9 }));

        var copy = await Json(await viewer.Http.PostAsJsonAsync(Url(src, "/copy"), new { release = 1, name = "My fork" }), HttpStatusCode.Created);
        Assert.Equal("My fork", (string)copy["name"]!);
        Assert.Equal("owner", (string)copy["myRole"]!);
        Assert.Null((int?)copy["latestRelease"]);

        // Same content, its own asset bytes, no members.
        var a = await owner.GetJsonAsync(Url(src, "/releases/1"));
        var b = await viewer.GetJsonAsync(Url(copy, "/draft/snapshot"));
        foreach (var k in new[] { "tokens", "components", "docs", "styles", "assets" })
            Assert.True(JsonNode.DeepEquals(a["snapshot"]![k], b[k]), k);
        var aid = (string)(await viewer.GetJsonAsync(Url(copy, "/draft/assets"))).AsArray().Single()!["id"]!;
        Assert.Equal(Png, await viewer.Http.GetByteArrayAsync(Url(copy, $"/draft/assets/{aid}/content")));
        Assert.Empty((await viewer.Http.GetFromJsonAsync<JsonArray>(Url(copy, "/members")))!);

        var draftCopy = await Json(await owner.Http.PostAsJsonAsync(Url(src, "/copy"), new { }), HttpStatusCode.Created);
        Assert.StartsWith("Copy of ", (string)draftCopy["name"]!);
        Assert.Equal(HttpStatusCode.BadRequest, await owner.StatusAsync(HttpMethod.Post, Url(src, "/copy"), new { name = new string('x', 101) }));
    }

    [Fact]
    public async Task Anyone_can_copy_a_public_release_but_not_its_draft_or_before_it_is_published()
    {
        var owner = await api.NewUserAsync(); var reader = await api.NewUserAsync();
        var ds = await owner.CreateDesignSystemAsync(new string('n', 100));
        await owner.StatusAsync(HttpMethod.Put, Url(ds, "/visibility"), new { visibility = "allUsers" });
        Assert.Equal(HttpStatusCode.NotFound, await reader.StatusAsync(HttpMethod.Post, Url(ds, "/copy"), new { release = 1 }));

        await owner.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "v1" });
        Assert.Equal(HttpStatusCode.Forbidden, await reader.StatusAsync(HttpMethod.Post, Url(ds, "/copy"), new { }));
        var copy = await Json(await reader.Http.PostAsJsonAsync(Url(ds, "/copy"), new { release = 1 }), HttpStatusCode.Created);
        Assert.Equal(100, ((string)copy["name"]!).Length); // "Copy of nnn…" shortened, not refused
        Assert.StartsWith("Copy of n", (string)copy["name"]!);
    }

    [Fact]
    public async Task Import_into_draft_refuses_a_preview_older_than_the_draft()
    {
        var owner = await api.NewUserAsync();
        var ds = await owner.CreateDesignSystemAsync("Busy");
        var seen = (string)(await owner.GetJsonAsync(Url(ds)))["updatedAt"]!;
        Assert.Equal(HttpStatusCode.NoContent, (await owner.UploadAsync(Url(ds, "/draft/import"), Zips.Fixture(), "x.zip", ("draftChangedAt", seen))).StatusCode);

        // The import itself changed the draft, so the old preview time is now stale.
        var stale = await owner.UploadAsync(Url(ds, "/draft/import"), Zips.Fixture(), "x.zip", ("draftChangedAt", seen));
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.Contains("changed the draft", await stale.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task A_small_zip_that_expands_into_a_huge_document_is_refused_before_parsing()
    {
        var u = await api.NewUserAsync();
        // Well under 1 MB compressed, 48 MB of tokens.json: parsing it used to cost GBs of memory.
        var bomb = Zips.Make(("tokens.json", "{\"x\":[" + string.Concat(Enumerable.Repeat("0,", 24_000_000)) + "0]}"));
        Assert.True(bomb.Length < 1_000_000);
        foreach (var url in new[] { "/api/design-systems/import/preview", "/api/design-systems/import" })
        {
            var res = await u.UploadAsync(url, bomb, "b.zip");
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains("expands to more than 30 MB", await res.Content.ReadAsStringAsync());
        }
        // Under the total but over the tokens cap (10 MB): refused before it's parsed.
        var tokens = Zips.Make(("tokens.json", "{\"x\":[" + string.Concat(Enumerable.Repeat("0,", 5_000_000)) + "0]}"));
        Assert.Contains("tokens.json is larger than 512 KB", await (await u.UploadAsync("/api/design-systems/import/preview", tokens, "t.zip")).Content.ReadAsStringAsync());
        // A lying header doesn't help: real bytes are counted too (a 600 KB preview, over its 512 KB cap).
        var big = Zips.Make(("tokens.json", "{}"), ("components/Big/preview.html", new string('a', 600 * 1024)));
        Assert.Contains("preview.html is larger than", await (await u.UploadAsync("/api/design-systems/import/preview", big, "b.zip")).Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Asset_names_with_quotes_or_control_characters_are_refused()
    {
        var u = await api.NewUserAsync();
        var png = new byte[] { 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a };
        var zip = Zips.Make(new[] { ("tokens.json", "{}"u8.ToArray()), ("assets/logos/a\"b.png", png) });
        var res = await u.UploadAsync("/api/design-systems/import/preview", zip, "a.zip");
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Contains("Invalid asset name", await res.Content.ReadAsStringAsync());

        var ds = await u.CreateDesignSystemAsync();
        var up = await u.UploadAsync($"/api/design-systems/{ds["id"]}/draft/assets", png, "bad\tname.png", ("group", "logos"));
        Assert.Equal(HttpStatusCode.BadRequest, up.StatusCode);
    }
}
