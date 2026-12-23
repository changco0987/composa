using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Composa.Api.Modules.Mcp;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Tests.Support;

/// <summary>One real MySQL database per test run: created, migrated, dropped. Server string from COMPOSA_TEST_MYSQL.</summary>
public sealed class ApiFixture : IAsyncLifetime
{
    private readonly string _server = Environment.GetEnvironmentVariable("COMPOSA_TEST_MYSQL") ?? "Server=127.0.0.1;Port=3306;User=composa;Password=composa_dev_pw";
    private readonly string _db = "composa_test_" + Guid.NewGuid().ToString("N")[..12]; // MySQL lock names (db name inside) are capped at 64 chars
    private WebApplicationFactory<Program>? _factory;

    public string ConnectionString => $"{_server};Database={_db}";
    public WebApplicationFactory<Program> Factory => _factory ??= Create(ConnectionString);

    public static WebApplicationFactory<Program> Create(string connectionString) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment("Testing");
            b.UseSetting("ConnectionStrings:Default", connectionString);
            b.UseSetting("RateLimit:AuthPerMinute", "100000");
            b.UseSetting("RateLimit:ApiKeyPerMinute", "100000");
            b.UseSetting("RateLimit:WritePerMinute", "100000");
            b.UseSetting("Admin:Emails", ServerAdminEmail);
            b.UseSetting("RateLimit:SearchPerMinute", "100000");
            // MCP tools call the API over loopback; in tests "loopback" is the in-memory TestServer.
            b.UseSetting("Mcp:SelfBaseUrl", "http://localhost/");
            b.ConfigureTestServices(s => s.AddHttpClient(SelfApi.ClientName)
                .ConfigurePrimaryHttpMessageHandler(sp => ((TestServer)sp.GetRequiredService<IServer>()).CreateHandler()));
        });

    public async Task InitializeAsync()
    {
        await using var ctx = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseMySql(ConnectionString, new MySqlServerVersion(new Version(8, 0, 46))).Options);
        await ctx.Database.MigrateAsync();
    }

    public async Task DisposeAsync()
    {
        _factory?.Dispose();
        await using var ctx = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseMySql(ConnectionString, new MySqlServerVersion(new Version(8, 0, 46))).Options);
        await ctx.Database.EnsureDeletedAsync();
    }

    public const string Password = "correct-horse-1";
    public const string ServerAdminEmail = "root-admin@example.test";

    /// <summary>Makes the user an admin (the backoffice also needs a session signed in with two-factor: see AdminTests).</summary>
    public async Task MakeAdminAsync(Guid userId)
    {
        await using var ctx = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseMySql(ConnectionString, new MySqlServerVersion(new Version(8, 0, 46))).Options);
        await ctx.Set<Composa.Api.Modules.Identity.User>().Where(u => u.Id == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.IsAdmin, true));
    }

    /// <summary>As if the user had signed in with a Google account using this address.</summary>
    public async Task VerifyEmailAsync(Guid userId)
    {
        await using var ctx = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseMySql(ConnectionString, new MySqlServerVersion(new Version(8, 0, 46))).Options);
        await ctx.Set<Composa.Api.Modules.Identity.User>().Where(u => u.Id == userId).ExecuteUpdateAsync(s => s.SetProperty(u => u.EmailVerified, true));
    }

    public HttpClient Anonymous() => Factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true, AllowAutoRedirect = false });

    public async Task<TestUser> NewUserAsync(string? name = null)
    {
        var c = Anonymous();
        var email = $"{(name ?? "u")}-{Guid.NewGuid():N}@example.test";
        var res = await c.PostAsJsonAsync("/api/auth/register", new { email, displayName = name ?? "User", password = "correct-horse-1" });
        res.EnsureSuccessStatusCode();
        var u = (await res.Content.ReadFromJsonAsync<JsonNode>())!;
        return new TestUser(c, Guid.Parse((string)u["id"]!), email);
    }
}

public sealed record TestUser(HttpClient Http, Guid Id, string Email)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<JsonNode> CreateDesignSystemAsync(string name = "Test DS")
    {
        var res = await Http.PostAsJsonAsync("/api/design-systems", new { name });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonNode>())!;
    }

    public async Task<JsonNode> GetJsonAsync(string url)
    {
        var res = await Http.GetAsync(url);
        Assert.True(res.IsSuccessStatusCode, $"GET {url} -> {(int)res.StatusCode}");
        return (await res.Content.ReadFromJsonAsync<JsonNode>())!;
    }

    public async Task<HttpStatusCode> StatusAsync(HttpMethod method, string url, object? body = null)
    {
        using var req = new HttpRequestMessage(method, url);
        if (body != null) req.Content = JsonContent.Create(body);
        return (await Http.SendAsync(req)).StatusCode;
    }

    public async Task<HttpResponseMessage> UploadAsync(string url, byte[] file, string fileName, params (string, string)[] fields)
    {
        var form = new MultipartFormDataContent { { new ByteArrayContent(file), "file", fileName } };
        foreach (var (k, v) in fields) form.Add(new StringContent(v), k);
        return await Http.PostAsync(url, form);
    }

    public async Task<HttpResponseMessage> ImportAsync(byte[] zip) => await UploadAsync("/api/design-systems/import", zip, "x.zip");
}

[CollectionDefinition("api")]
public class ApiCollection : ICollectionFixture<ApiFixture>;
