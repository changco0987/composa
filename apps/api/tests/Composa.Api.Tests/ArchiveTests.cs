using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Composa.Api.Tests.Support;

namespace Composa.Api.Tests;

[Collection("api")]
public class ArchiveTests(ApiFixture api)
{
    private static string Url(JsonNode ds, string rest = "") => $"/api/design-systems/{(string)ds["id"]!}{rest}";
    private static async Task<string[]> List(TestUser u, string scope) =>
        (await u.Http.GetFromJsonAsync<JsonArray>($"/api/design-systems?scope={scope}"))!.Select(d => (string)d!["id"]!).ToArray();
    private static readonly object Component = new { name = "Button", group = "Actions", subtitle = (string?)null, height = 96, readme = "", previewHtml = "<b>x</b>" };

    [Fact]
    public async Task Archived_design_systems_are_read_only_and_listed_only_under_archived()
    {
        var owner = await api.NewUserAsync(); var editor = await api.NewUserAsync(); var viewer = await api.NewUserAsync(); var stranger = await api.NewUserAsync();
        var ds = await owner.CreateDesignSystemAsync();
        var id = (string)ds["id"]!;
        await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{editor.Id}"), new { role = "editor" });
        await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{viewer.Id}"), new { role = "viewer" });
        await owner.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "v1" });
        await owner.StatusAsync(HttpMethod.Put, Url(ds, "/visibility"), new { visibility = "allUsers" });

        // Only the owner archives.
        Assert.Equal(HttpStatusCode.Forbidden, await editor.StatusAsync(HttpMethod.Put, Url(ds, "/archived"), new { archived = true }));
        var archived = await owner.Http.PutAsJsonAsync(Url(ds, "/archived"), new { archived = true });
        Assert.Equal(HttpStatusCode.OK, archived.StatusCode);
        Assert.NotNull((await archived.Content.ReadFromJsonAsync<JsonObject>())!["archivedAt"]?.GetValue<DateTime>());

        // Lists: only under "archived" for the people in it; gone from the public feed.
        Assert.DoesNotContain(id, await List(owner, "mine"));
        Assert.Contains(id, await List(owner, "archived"));
        Assert.Contains(id, await List(editor, "archived"));
        Assert.DoesNotContain(id, await List(viewer, "shared"));
        Assert.Contains(id, await List(viewer, "archived"));
        Assert.DoesNotContain(id, await List(stranger, "public"));
        Assert.DoesNotContain(id, await List(stranger, "archived"));

        // Reading still works; every change is refused with 409, for owner and editor alike.
        Assert.Equal(HttpStatusCode.OK, await editor.StatusAsync(HttpMethod.Get, Url(ds, "/draft/tokens")));
        Assert.Equal(HttpStatusCode.Conflict, await editor.StatusAsync(HttpMethod.Post, Url(ds, "/draft/components"), Component));
        Assert.Equal(HttpStatusCode.Conflict, await owner.StatusAsync(HttpMethod.Post, Url(ds, "/releases"), new { notes = "v2" }));
        Assert.Equal(HttpStatusCode.Conflict, await owner.StatusAsync(HttpMethod.Patch, Url(ds), new { name = "Renamed", description = "", version = (int)ds["version"]! }));
        // Who can see it stays manageable.
        Assert.Equal(HttpStatusCode.OK, await owner.StatusAsync(HttpMethod.Put, Url(ds, "/visibility"), new { visibility = "private" }));
        Assert.Equal(HttpStatusCode.NoContent, await owner.StatusAsync(HttpMethod.Delete, Url(ds, $"/members/{viewer.Id}")));
        Assert.Equal(HttpStatusCode.OK, await owner.StatusAsync(HttpMethod.Put, Url(ds, "/visibility"), new { visibility = "allUsers" }));
        await owner.StatusAsync(HttpMethod.Put, Url(ds, $"/members/{viewer.Id}"), new { role = "viewer" });
        var refused = await owner.Http.PostAsJsonAsync(Url(ds, "/draft/components"), Component);
        Assert.Contains("archived", await refused.Content.ReadAsStringAsync());

        // Archiving twice keeps it archived; restoring brings everything back.
        Assert.Equal(HttpStatusCode.OK, await owner.StatusAsync(HttpMethod.Put, Url(ds, "/archived"), new { archived = true }));
        var restored = await owner.Http.PutAsJsonAsync(Url(ds, "/archived"), new { archived = false });
        Assert.Null((await restored.Content.ReadFromJsonAsync<JsonObject>())!["archivedAt"]);
        Assert.Contains(id, await List(owner, "mine"));
        Assert.Contains(id, await List(stranger, "public"));
        Assert.Equal(HttpStatusCode.Created, await editor.StatusAsync(HttpMethod.Post, Url(ds, "/draft/components"), Component));
    }

    [Fact]
    public async Task An_archived_design_system_can_still_be_deleted()
    {
        var owner = await api.NewUserAsync();
        var ds = await owner.CreateDesignSystemAsync();
        await owner.StatusAsync(HttpMethod.Put, Url(ds, "/archived"), new { archived = true });
        Assert.Equal(HttpStatusCode.NoContent, await owner.StatusAsync(HttpMethod.Delete, Url(ds)));
        Assert.Equal(HttpStatusCode.NotFound, await owner.StatusAsync(HttpMethod.Get, Url(ds)));
    }
}
