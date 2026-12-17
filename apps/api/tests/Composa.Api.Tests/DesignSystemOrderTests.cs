using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Composa.Api.Tests.Support;

namespace Composa.Api.Tests;

[Collection("api")]
public class DesignSystemOrderTests(ApiFixture api)
{
    private static string Id(JsonNode ds) => (string)ds["id"]!;

    private static async Task<string[]> Mine(TestUser u) =>
        (await u.Http.GetFromJsonAsync<JsonArray>("/api/design-systems?scope=mine"))!.Select(d => (string)d!["id"]!).ToArray();

    [Fact]
    public async Task Custom_order_is_per_user_and_new_design_systems_come_first()
    {
        var a = await api.NewUserAsync(); var b = await api.NewUserAsync();
        var one = await a.CreateDesignSystemAsync(); var two = await a.CreateDesignSystemAsync(); var three = await a.CreateDesignSystemAsync();
        foreach (var ds in new[] { one, two, three })
            await a.StatusAsync(HttpMethod.Put, $"/api/design-systems/{Id(ds)}/members/{b.Id}", new { role = "editor" });

        Assert.Equal([Id(three), Id(two), Id(one)], await Mine(a)); // nothing placed yet: newest first

        Assert.Equal(HttpStatusCode.NoContent, await a.StatusAsync(HttpMethod.Put, "/api/design-systems/order", new { ids = new[] { Id(one), Id(three), Id(two) } }));
        Assert.Equal([Id(one), Id(three), Id(two)], await Mine(a));
        Assert.Equal([Id(three), Id(two), Id(one)], await Mine(b)); // someone else's order is untouched

        var four = await a.CreateDesignSystemAsync();
        Assert.Equal([Id(four), Id(one), Id(three), Id(two)], await Mine(a));

        // b arranges their list; a role change moves "two" to b's other list and forgets its place there.
        Assert.Equal(HttpStatusCode.NoContent, await b.StatusAsync(HttpMethod.Put, "/api/design-systems/order", new { ids = new[] { Id(one), Id(two), Id(three) } }));
        await a.StatusAsync(HttpMethod.Put, $"/api/design-systems/{Id(two)}/members/{b.Id}", new { role = "viewer" });
        await a.StatusAsync(HttpMethod.Put, $"/api/design-systems/{Id(two)}/members/{b.Id}", new { role = "editor" });
        Assert.Equal([Id(two), Id(one), Id(three)], await Mine(b));

        Assert.Equal(HttpStatusCode.NoContent, await a.StatusAsync(HttpMethod.Delete, $"/api/design-systems/{Id(three)}"));
        Assert.Equal([Id(four), Id(one), Id(two)], await Mine(a));
    }

    [Fact]
    public async Task Order_is_validated()
    {
        var u = await api.NewUserAsync();
        var ds = await u.CreateDesignSystemAsync();
        Assert.Equal(HttpStatusCode.BadRequest, await u.StatusAsync(HttpMethod.Put, "/api/design-systems/order", new { ids = new[] { Id(ds), Id(ds) } }));
        Assert.Equal(HttpStatusCode.BadRequest, await u.StatusAsync(HttpMethod.Put, "/api/design-systems/order", new { ids = Enumerable.Range(0, 501).Select(_ => Guid.NewGuid()) }));
        // Unknown ids are ignored rather than failing the whole save.
        Assert.Equal(HttpStatusCode.NoContent, await u.StatusAsync(HttpMethod.Put, "/api/design-systems/order", new { ids = new[] { Guid.NewGuid().ToString(), Id(ds) } }));
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Anonymous().PutAsJsonAsync("/api/design-systems/order", new { ids = Array.Empty<Guid>() })).StatusCode);
    }
}
