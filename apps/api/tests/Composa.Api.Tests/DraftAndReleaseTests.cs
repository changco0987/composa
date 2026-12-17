using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Composa.Api.Tests.Support;

namespace Composa.Api.Tests;

[Collection("api")]
public class DraftAndReleaseTests(ApiFixture api)
{
    private static string Url(JsonNode ds, string rest = "") => $"/api/design-systems/{(string)ds["id"]!}{rest}";

    private static async Task<JsonNode> Import(TestUser u, byte[] zip)
    {
        var res = await u.ImportAsync(zip);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonNode>())!;
    }

    [Fact]
    public async Task Stale_token_version_is_409()
    {
        var u = await api.NewUserAsync();
        var ds = await u.CreateDesignSystemAsync();
        var t = await u.GetJsonAsync(Url(ds, "/draft/tokens"));
        var body = new { document = t["document"], version = (int)t["version"]! };
        Assert.Equal(HttpStatusCode.OK, await u.StatusAsync(HttpMethod.Put, Url(ds, "/draft/tokens"), body));
        Assert.Equal(HttpStatusCode.Conflict, await u.StatusAsync(HttpMethod.Put, Url(ds, "/draft/tokens"), body));
        Assert.Equal(HttpStatusCode.BadRequest, await u.StatusAsync(HttpMethod.Put, Url(ds, "/draft/tokens"), new { document = new { color = new { tokens = new[] { new { name = "Bad Name", value = "1" } } } }, version = 2 }));
    }

    [Fact]
    public async Task Component_name_taken_is_409_and_stale_update_is_409()
    {
        var u = await api.NewUserAsync();
        var ds = await u.CreateDesignSystemAsync();
        var input = new { name = "Button", group = "Actions", subtitle = (string?)null, height = 96, readme = "r", previewHtml = "<b>x</b>" };
        var created = await u.Http.PostAsJsonAsync(Url(ds, "/draft/components"), input);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, await u.StatusAsync(HttpMethod.Post, Url(ds, "/draft/components"), input));
        var c = (await created.Content.ReadFromJsonAsync<JsonNode>())!;
        var put = new { input.name, input.group, subtitle = "s", input.height, input.readme, input.previewHtml, version = (int)c["version"]! };
        Assert.Equal(HttpStatusCode.OK, await u.StatusAsync(HttpMethod.Put, Url(ds, $"/draft/components/{(string)c["id"]!}"), put));
        Assert.Equal(HttpStatusCode.Conflict, await u.StatusAsync(HttpMethod.Put, Url(ds, $"/draft/components/{(string)c["id"]!}"), put));
    }

    [Fact]
    public async Task Import_fixture_creates_components_docs_and_round_trips_tokens()
    {
        var u = await api.NewUserAsync();
        var ds = await Import(u, Zips.Fixture());
        Assert.Equal("owner", (string)ds["myRole"]!);

        var components = (await u.GetJsonAsync(Url(ds, "/draft/components"))).AsArray();
        var expected = Directory.GetDirectories(Path.Combine(Zips.FixtureDir, "components")).Count(d => File.Exists(Path.Combine(d, "preview.html")));
        Assert.Equal(expected, components.Count);
        Assert.Equal(14, components.Count);

        var docs = (await u.GetJsonAsync(Url(ds, "/draft/docs"))).AsArray();
        Assert.Equal(["readme", "wireframes"], docs.Select(d => (string)d!["slug"]!).Order().ToArray());

        var tokens = await u.GetJsonAsync(Url(ds, "/draft/tokens"));
        Assert.True(JsonExt.Same(JsonNode.Parse(File.ReadAllText(Path.Combine(Zips.FixtureDir, "tokens.json"))), tokens["document"]));
        Assert.False(string.IsNullOrWhiteSpace((string)(await u.GetJsonAsync(Url(ds, "/draft/styles")))["css"]!));
    }

    [Fact]
    public async Task Import_rejects_bad_zip_and_oversize()
    {
        var u = await api.NewUserAsync();
        async Task Bad(byte[] zip)
        {
            var res = await u.ImportAsync(zip);
            Assert.True(res.StatusCode == HttpStatusCode.BadRequest, $"{(int)res.StatusCode}: {await res.Content.ReadAsStringAsync()}");
        }
        await Bad("nope"u8.ToArray());
        await Bad(Zips.Make(("tokens.json", "{}"), ("../evil", "x")));
        await Bad(Zips.Make(("README.md", "# hi"))); // no tokens.json
        await Bad(Zips.Make(("tokens.json", """{"color":{"tokens":[{"name":"BAD","value":"1"}]}}""")));
        var big = new byte[21 * 1024 * 1024]; new Random(1).NextBytes(big);
        Assert.Contains((await u.ImportAsync(big)).StatusCode, new[] { HttpStatusCode.BadRequest, HttpStatusCode.RequestEntityTooLarge });
    }

    [Fact]
    public async Task Publish_edit_restore_and_export_round_trip()
    {
        var u = await api.NewUserAsync();
        var ds = await Import(u, Zips.Fixture());
        var draft0 = await u.GetJsonAsync(Url(ds, "/draft/snapshot"));

        var pub = await u.Http.PostAsJsonAsync(Url(ds, "/releases"), new { notes = "first" });
        Assert.Equal(HttpStatusCode.Created, pub.StatusCode);
        Assert.Equal(1, (int)(await pub.Content.ReadFromJsonAsync<JsonNode>())!["number"]!);
        var s = await u.GetJsonAsync(Url(ds));
        Assert.Equal(1, (int)s["latestRelease"]!);
        Assert.False((bool)s["hasUnpublishedChanges"]!);

        var styles = await u.GetJsonAsync(Url(ds, "/draft/styles"));
        Assert.Equal(HttpStatusCode.OK, await u.StatusAsync(HttpMethod.Put, Url(ds, "/draft/styles"), new { css = "/* edited */", version = (int)styles["version"]! }));
        Assert.True((bool)(await u.GetJsonAsync(Url(ds)))["hasUnpublishedChanges"]!);

        var list = (await u.GetJsonAsync(Url(ds, "/releases"))).AsArray();
        Assert.Single(list);
        Assert.Null(list[0]!["snapshot"]);
        var release1 = await u.GetJsonAsync(Url(ds, "/releases/1"));
        Assert.True(JsonExt.Same(draft0, release1["snapshot"]), "release snapshot must not change after a draft edit");
        Assert.Equal("first", (string)release1["release"]!["notes"]!);

        Assert.Equal(HttpStatusCode.NoContent, await u.StatusAsync(HttpMethod.Post, Url(ds, "/releases/1/restore")));
        Assert.True(JsonExt.Same(release1["snapshot"], await u.GetJsonAsync(Url(ds, "/draft/snapshot"))));
        Assert.Contains((await u.GetJsonAsync(Url(ds, "/activity"))).AsArray(), a => (string)a!["action"]! == "release.restore");

        var zip = await u.Http.GetByteArrayAsync(Url(ds, "/releases/1/export.zip"));
        var copy = await Import(u, zip);
        Assert.True(JsonExt.Same(release1["snapshot"], await u.GetJsonAsync(Url(copy, "/draft/snapshot"))), "export then import must give the same snapshot");

        // The restored draft equals v1, so there is nothing to publish until something changes.
        Assert.Equal(HttpStatusCode.Conflict, await u.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "same as v1" }));
        styles = await u.GetJsonAsync(Url(ds, "/draft/styles"));
        Assert.Equal(HttpStatusCode.OK, await u.StatusAsync(HttpMethod.Put, Url(ds, "/draft/styles"), new { css = "/* v2 */", version = (int)styles["version"]! }));
        var second = await u.Http.PostAsJsonAsync(Url(ds, "/releases"), new { notes = "second" });
        Assert.Equal(2, (int)(await second.Content.ReadFromJsonAsync<JsonNode>())!["number"]!);
        Assert.Equal(HttpStatusCode.BadRequest, await u.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = " " }));
    }

    [Fact]
    public async Task Deleted_draft_asset_is_still_served_by_the_release()
    {
        var u = await api.NewUserAsync();
        var ds = await u.CreateDesignSystemAsync();
        var svg = "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"u8.ToArray();
        var up = await u.UploadAsync(Url(ds, "/draft/assets"), svg, "logo.svg", ("group", "Logos"));
        Assert.Equal(HttpStatusCode.Created, up.StatusCode);
        var asset = (await up.Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.Equal("image/svg+xml", (string)asset["contentType"]!);
        Assert.Equal(HttpStatusCode.Conflict, (await u.UploadAsync(Url(ds, "/draft/assets"), svg, "logo.svg", ("group", "Logos"))).StatusCode);
        var font = await (await u.UploadAsync(Url(ds, "/draft/assets"), [1, 2, 3], "f.woff2", ("group", "Fonts"))).Content.ReadFromJsonAsync<JsonNode>();
        Assert.Equal(HttpStatusCode.BadRequest, (await u.UploadAsync(Url(ds, "/draft/assets"), [1], "x.exe", ("group", "Logos"))).StatusCode);
        Assert.Contains((await u.UploadAsync(Url(ds, "/draft/assets"), new byte[2 * 1024 * 1024 + 1], "big.png", ("group", "Logos"))).StatusCode,
            new[] { HttpStatusCode.BadRequest, HttpStatusCode.RequestEntityTooLarge });

        var draftContent = await u.Http.GetAsync(Url(ds, $"/draft/assets/{(string)asset["id"]!}/content"));
        Assert.Equal(svg, await draftContent.Content.ReadAsByteArrayAsync());

        await u.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "with logo" });
        Assert.Equal(HttpStatusCode.NoContent, await u.StatusAsync(HttpMethod.Delete, Url(ds, $"/draft/assets/{(string)asset["id"]!}")));
        Assert.Equal(HttpStatusCode.NotFound, await u.StatusAsync(HttpMethod.Get, Url(ds, $"/draft/assets/{(string)asset["id"]!}/content")));

        var res = await u.Http.GetAsync(Url(ds, $"/releases/1/assets/{(string)asset["sha256"]!}"));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal(svg, await res.Content.ReadAsByteArrayAsync());
        Assert.Equal("nosniff", res.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("default-src 'none'; style-src 'unsafe-inline'; sandbox", res.Headers.GetValues("Content-Security-Policy").Single());
        Assert.StartsWith("inline", res.Content.Headers.ContentDisposition!.ToString());
        Assert.Equal("image/svg+xml", res.Content.Headers.ContentType!.MediaType);

        var fontRes = await u.Http.GetAsync(Url(ds, $"/releases/1/assets/{(string)font!["sha256"]!}"));
        Assert.StartsWith("attachment", fontRes.Content.Headers.ContentDisposition!.ToString());
        Assert.Equal(HttpStatusCode.NotFound, (await u.Http.GetAsync(Url(ds, $"/releases/1/assets/{new string('0', 64)}"))).StatusCode);

        // restoring the release brings the deleted asset back, and a release export carries its bytes
        await u.StatusAsync(HttpMethod.Post, Url(ds, "/releases/1/restore"));
        Assert.Equal(2, (await u.GetJsonAsync(Url(ds, "/draft/assets"))).AsArray().Count);
        var zip = new System.IO.Compression.ZipArchive(new MemoryStream(await u.Http.GetByteArrayAsync(Url(ds, "/releases/1/export.zip"))));
        Assert.NotNull(zip.GetEntry("assets/Logos/logo.svg"));
    }
}
