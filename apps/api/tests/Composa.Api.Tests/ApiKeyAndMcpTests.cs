using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Composa.Api.Modules.Identity;
using Composa.Api.Tests.Support;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;

namespace Composa.Api.Tests;

[Collection("api")]
public class ApiKeyAndMcpTests(ApiFixture api)
{
    private static async Task<(string Token, JsonNode Key)> NewKeyAsync(TestUser u, string scope = "full", int days = 30)
    {
        var res = await u.Http.PostAsJsonAsync("/api/auth/api-keys", new { name = "agent", scope, expiresInDays = days, currentPassword = ApiFixture.Password });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var body = (await res.Content.ReadFromJsonAsync<JsonNode>())!;
        return ((string)body["token"]!, body["key"]!);
    }

    private HttpClient Bearer(string token)
    {
        var c = api.Factory.CreateClient();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return c;
    }

    private async Task<McpClient> McpAsync(string token)
    {
        var transport = new HttpClientTransport(new HttpClientTransportOptions { Endpoint = new Uri("http://localhost/mcp") }, Bearer(token), ownsHttpClient: true);
        return await McpClient.CreateAsync(transport);
    }

    private static string Text(CallToolResult r) => string.Join("", r.Content.OfType<TextContentBlock>().Select(b => b.Text));

    [Fact]
    public void Token_format_has_prefix_and_checksum()
    {
        var t = ApiKeyToken.Create();
        Assert.StartsWith("cmp_", t);
        Assert.Equal(ApiKeyToken.Length, t.Length);
        Assert.True(ApiKeyToken.IsWellFormed(t));
        var typo = t[..10] + (t[10] == 'a' ? 'b' : 'a') + t[11..];
        Assert.False(ApiKeyToken.IsWellFormed(typo));
        Assert.NotEqual(t, ApiKeyToken.Create());
    }

    [Fact]
    public async Task Key_lifecycle_create_use_rotate_revoke()
    {
        var u = await api.NewUserAsync("Keys");
        var (token, key) = await NewKeyAsync(u);
        Assert.Equal(token[^4..], (string)key["last4"]!);
        Assert.DoesNotContain(token, await u.Http.GetStringAsync("/api/auth/api-keys")); // the secret is shown once only

        var c = Bearer(token);
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await c.PostAsJsonAsync("/api/design-systems", new { name = "By key" })).StatusCode);
        // A key cannot manage keys.
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/auth/api-keys")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/api-keys", new { name = "x", scope = "full", expiresInDays = 1 })).StatusCode);

        // Rotation with a grace period: both work, the new key keeps the full lifetime, and a key rotates only once.
        var id = (string)key["id"]!;
        var r1 = (await (await u.Http.PostAsJsonAsync($"/api/auth/api-keys/{id}/rotate", new { graceHours = 24, currentPassword = ApiFixture.Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        var token2 = (string)r1["token"]!;
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Bearer(token2).GetAsync("/api/auth/me")).StatusCode);
        var k2 = r1["key"]!;
        Assert.Equal(30, ((DateTime)k2["expiresAt"]! - (DateTime)k2["createdAt"]!).TotalDays, 0.01);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync($"/api/auth/api-keys/{id}/rotate", new { graceHours = 168, currentPassword = ApiFixture.Password })).StatusCode);

        // With no grace the replaced key stops at once.
        var id2 = (string)k2["id"]!;
        var r2 = (await (await u.Http.PostAsJsonAsync($"/api/auth/api-keys/{id2}/rotate", new { graceHours = 0, currentPassword = ApiFixture.Password })).Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.Equal(HttpStatusCode.Unauthorized, (await Bearer(token2).GetAsync("/api/auth/me")).StatusCode);
        var token3 = (string)r2["token"]!;
        Assert.Equal(HttpStatusCode.OK, (await Bearer(token3).GetAsync("/api/auth/me")).StatusCode);

        // Revoke.
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.DeleteAsync($"/api/auth/api-keys/{(string)r2["key"]!["id"]!}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Bearer(token3).GetAsync("/api/auth/me")).StatusCode);

        // Garbage and bad input.
        Assert.Equal(HttpStatusCode.Unauthorized, (await Bearer("cmp_nope").GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync("/api/auth/api-keys", new { name = "x", scope = "full", expiresInDays = 400 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PostAsJsonAsync($"/api/auth/api-keys/{Guid.NewGuid()}/rotate", new { graceHours = 999 })).StatusCode);
    }

    [Fact]
    public async Task Other_users_keys_are_invisible()
    {
        var a = await api.NewUserAsync("A");
        var b = await api.NewUserAsync("B");
        var (_, key) = await NewKeyAsync(a);
        Assert.Equal(HttpStatusCode.NotFound, (await b.Http.DeleteAsync($"/api/auth/api-keys/{(string)key["id"]!}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await b.Http.PostAsJsonAsync($"/api/auth/api-keys/{(string)key["id"]!}/rotate", new { graceHours = 0, currentPassword = ApiFixture.Password })).StatusCode);
        Assert.Equal("[]", await b.Http.GetStringAsync("/api/auth/api-keys"));
    }

    [Fact]
    public async Task Read_only_key_can_read_but_not_write()
    {
        var u = await api.NewUserAsync("Reader");
        var ds = await u.CreateDesignSystemAsync();
        var (token, _) = await NewKeyAsync(u, "read");
        var c = Bearer(token);
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync($"/api/design-systems/{(string)ds["id"]!}/draft/tokens")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await c.PostAsJsonAsync("/api/design-systems", new { name = "nope" })).StatusCode);

        await using var mcp = await McpAsync(token);
        var r = await mcp.CallToolAsync("create_design_system", new Dictionary<string, object?> { ["name"] = "nope" });
        Assert.True(r.IsError);
        Assert.Contains("403", Text(r));
    }

    [Fact]
    public async Task Mcp_requires_a_key()
    {
        var u = await api.NewUserAsync("Cookie");
        var anon = api.Factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostAsync("/mcp", JsonContent.Create(new { jsonrpc = "2.0", id = 1, method = "tools/list" }))).StatusCode);
        // A browser cookie is not enough either.
        Assert.Equal(HttpStatusCode.Unauthorized, (await u.Http.PostAsync("/mcp", JsonContent.Create(new { jsonrpc = "2.0", id = 1, method = "tools/list" }))).StatusCode);
    }

    [Fact]
    public async Task Mcp_tools_work_and_respect_roles()
    {
        var owner = await api.NewUserAsync("Owner");
        var (token, _) = await NewKeyAsync(owner);
        await using var mcp = await McpAsync(token);

        var tools = (await mcp.ListToolsAsync()).Select(t => t.Name).ToHashSet();
        foreach (var n in new[] { "list_design_systems", "get_draft_snapshot", "save_tokens", "create_component", "publish_release", "import_design_system", "delete_design_system" })
            Assert.Contains(n, tools);

        var created = JsonNode.Parse(Text(await mcp.CallToolAsync("create_design_system", new Dictionary<string, object?> { ["name"] = "Via MCP" })))!;
        var id = (string)created["id"]!;
        var tokens = JsonNode.Parse(Text(await mcp.CallToolAsync("get_tokens", new Dictionary<string, object?> { ["designSystemId"] = id })))!;
        var doc = tokens["document"]!;
        doc["color"]!["tokens"]!.AsArray().Add(new JsonObject { ["name"] = "color-brand", ["value"] = "#7b1113" });
        var saved = await mcp.CallToolAsync("save_tokens", new Dictionary<string, object?>
        {
            ["designSystemId"] = id, ["document"] = JsonSerializer.Deserialize<JsonElement>(doc.ToJsonString()), ["version"] = (int)tokens["version"]!,
        });
        Assert.True(saved.IsError != true, Text(saved));
        // Stale version -> the API's edit conflict reaches the model.
        var stale = await mcp.CallToolAsync("save_tokens", new Dictionary<string, object?>
        {
            ["designSystemId"] = id, ["document"] = JsonSerializer.Deserialize<JsonElement>(doc.ToJsonString()), ["version"] = (int)tokens["version"]!,
        });
        Assert.True(stale.IsError);
        Assert.Contains("409", Text(stale));

        var comp = await mcp.CallToolAsync("create_component", new Dictionary<string, object?>
        {
            ["designSystemId"] = id, ["name"] = "Button", ["group"] = "Actions", ["previewHtml"] = "<button>Hi</button>",
        });
        Assert.True(comp.IsError != true, Text(comp));
        var rel = await mcp.CallToolAsync("publish_release", new Dictionary<string, object?> { ["designSystemId"] = id, ["notes"] = "First" });
        Assert.True(rel.IsError != true, Text(rel));
        var zip = Text(await mcp.CallToolAsync("export_zip", new Dictionary<string, object?> { ["designSystemId"] = id, ["release"] = 1 }));
        Assert.Equal((byte)'P', Convert.FromBase64String(zip)[0]); // zip magic "PK"

        // A viewer's key can read releases but cannot edit the draft.
        var viewer = await api.NewUserAsync("Viewer");
        Assert.Equal(HttpStatusCode.OK, (await owner.Http.PutAsJsonAsync($"/api/design-systems/{id}/members/{viewer.Id}", new { role = "viewer" })).StatusCode);
        var (vToken, _) = await NewKeyAsync(viewer);
        await using var vMcp = await McpAsync(vToken);
        Assert.True((await vMcp.CallToolAsync("list_releases", new Dictionary<string, object?> { ["designSystemId"] = id })).IsError != true);
        var denied = await vMcp.CallToolAsync("create_component", new Dictionary<string, object?>
        {
            ["designSystemId"] = id, ["name"] = "Nope", ["group"] = "x", ["previewHtml"] = "<p/>",
        });
        Assert.True(denied.IsError);
        Assert.Contains("403", Text(denied));
    }
}

public class InternalHeaderTests
{
    [Fact]
    public void Only_the_process_secret_marks_a_request_internal()
    {
        var ok = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        ok.Request.Headers[Composa.Api.Modules.Mcp.SelfApi.InternalHeader] = Composa.Api.Modules.Mcp.SelfApi.InternalSecret;
        Assert.True(Composa.Api.Modules.Mcp.SelfApi.IsInternal(ok.Request));
        var forged = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        forged.Request.Headers[Composa.Api.Modules.Mcp.SelfApi.InternalHeader] = "1";
        Assert.False(Composa.Api.Modules.Mcp.SelfApi.IsInternal(forged.Request));
        Assert.False(Composa.Api.Modules.Mcp.SelfApi.IsInternal(new Microsoft.AspNetCore.Http.DefaultHttpContext().Request));
    }
}
