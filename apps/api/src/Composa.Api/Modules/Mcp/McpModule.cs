using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Mvc;
using ModelContextProtocol;

namespace Composa.Api.Modules.Mcp;

/// <summary>
/// MCP server at /mcp (Streamable HTTP, stateless). Each tool calls this API's own /api over loopback with the caller's key,
/// so access levels, validation, edit conflicts and read-only keys behave exactly as in the app.
/// </summary>
public static class McpModule
{
    public const string ApiKeyScheme = "ApiKey"; // Identity's ApiKeyAuthenticationHandler.SchemeName; modules don't reference each other
    public const long MaxRequestBytes = 32L * 1024 * 1024; // a 20 MB import zip as base64

    private const string Instructions = """
        Composa hosts design systems: tokens (colors, typography, spacing, radius, shadow), components (HTML previews plus a shared
        stylesheet), docs pages (markdown) and assets. Users edit a draft and publish numbered releases.
        Start with list_design_systems, then get_draft_snapshot to see everything in one call.
        Edits use optimistic concurrency: pass the `version` you last read; a 409 means someone changed it, so read again and retry.
        Token documents must keep the shape returned by get_tokens (names: lowercase letters, numbers and dashes).
        Files (assets, zips) travel as base64.
        """;

    public static IServiceCollection AddMcpModule(this IServiceCollection s)
    {
        s.AddHttpClient(SelfApi.ClientName, c => c.Timeout = Timeout.InfiniteTimeSpan); // long imports; the caller's RequestAborted still cancels
        s.AddScoped<SelfApi>();
        s.AddMcpServer(o =>
        {
            o.ServerInfo = new() { Name = "composa", Version = "1.0.0" };
            o.ServerInstructions = Instructions;
        }).WithHttpTransport(o => o.Stateless = true).WithTools<ComposaTools>();
        return s;
    }

    public static void MapMcpEndpoints(this IEndpointRouteBuilder app) =>
        app.MapMcp("/mcp")
            .RequireAuthorization(p => p.AddAuthenticationSchemes(ApiKeyScheme).RequireAuthenticatedUser())
            .WithMetadata(new RequestSizeLimitAttribute(MaxRequestBytes))
            .ExcludeFromDescription();
}

/// <summary>Calls this API over loopback as the MCP caller. Errors become McpException so the model sees the API's message.</summary>
public sealed class SelfApi(IHttpClientFactory clients, IHttpContextAccessor http, IServer server, IConfiguration config)
{
    public const string ClientName = "composa-self";

    /// <summary>Marks this process's own loopback calls (exempt from the per-IP key limit; the /mcp call itself was counted).
    /// A secret, not an address: behind proxies every request can look like loopback.</summary>
    public const string InternalHeader = "X-Composa-Internal";
    public static readonly string InternalSecret = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32));
    public static bool IsInternal(HttpRequest r) => r.Headers[InternalHeader].ToString() is { Length: > 0 } v
        && System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(System.Text.Encoding.ASCII.GetBytes(v), System.Text.Encoding.ASCII.GetBytes(InternalSecret));
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private Uri BaseUri()
    {
        if (config["Mcp:SelfBaseUrl"] is { Length: > 0 } configured) return new Uri(configured.TrimEnd('/') + "/");
        var address = server.Features.Get<IServerAddressesFeature>()?.Addresses.FirstOrDefault(a => a.StartsWith("http://", StringComparison.Ordinal))
            ?? throw new InvalidOperationException("No http:// address to call the API on; set Mcp:SelfBaseUrl.");
        var u = new UriBuilder(address.Replace("://+", "://localhost").Replace("://*", "://localhost"));
        if (u.Host is "0.0.0.0" or "[::]" or "::" or "localhost") u.Host = "127.0.0.1";
        u.Path = "/";
        return u.Uri;
    }

    public async Task<string> SendAsync(HttpMethod method, string path, object? body = null, HttpContent? content = null)
    {
        using var res = await RawAsync(method, path, body is null ? content : JsonContent.Create(body, options: Json));
        var text = await res.Content.ReadAsStringAsync();
        return text.Length == 0 ? """{"ok":true}""" : text;
    }

    public Task<string> GetAsync(string path) => SendAsync(HttpMethod.Get, path);

    public async Task<string> GetBase64Async(string path)
    {
        using var res = await RawAsync(HttpMethod.Get, path, null);
        return Convert.ToBase64String(await res.Content.ReadAsByteArrayAsync());
    }

    private async Task<HttpResponseMessage> RawAsync(HttpMethod method, string path, HttpContent? content)
    {
        var ctx = http.HttpContext ?? throw new InvalidOperationException("No HTTP request");
        var req = new HttpRequestMessage(method, new Uri(BaseUri(), "api/" + path)) { Content = content };
        req.Headers.Authorization = AuthenticationHeaderValue.Parse(ctx.Request.Headers.Authorization.ToString());
        req.Headers.Add(InternalHeader, InternalSecret);
        var res = await clients.CreateClient(ClientName).SendAsync(req, ctx.RequestAborted);
        if (res.IsSuccessStatusCode) return res;
        var text = await res.Content.ReadAsStringAsync();
        res.Dispose();
        string? detail = null;
        try { var p = JsonNode.Parse(text); detail = (string?)p?["detail"] ?? (string?)p?["title"]; } catch (JsonException) { }
        throw new McpException($"HTTP {(int)res.StatusCode}: {detail ?? res.ReasonPhrase ?? "request failed"}");
    }
}
