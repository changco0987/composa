using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Composa.Api.Modules.Assets;
using Composa.Api.Modules.Components;
using Composa.Api.Modules.DesignSystems;
using Composa.Api.Modules.Docs;
using Composa.Api.Modules.Identity;
using Composa.Api.Modules.Mcp;
using Composa.Api.Modules.Releases;
using Composa.Api.Modules.Tokens;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
var services = builder.Services;

// The connection is resolved lazily, so tooling that only builds the host (OpenAPI generation) never touches the database.
services.AddDbContext<AppDbContext>((sp, o) => o.UseMySql(
    sp.GetRequiredService<IConfiguration>().GetConnectionString("Default") ?? throw new InvalidOperationException("ConnectionStrings:Default is not set"),
    new MySqlServerVersion(new Version(8, 0, 46))));

services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase, allowIntegerValues: false));
    o.SerializerOptions.NumberHandling = JsonNumberHandling.Strict; // numbers are numbers: keeps OpenAPI types to `integer`
});
services.AddProblemDetails();
services.AddExceptionHandler<ApiExceptionHandler>();
services.AddOpenApi(o => o.AddDocumentTransformer((doc, _, _) =>
{
    // Endpoint discovery order varies between builds; sorted paths keep the committed OpenAPI file stable for the CI drift check.
    var sorted = doc.Paths.OrderBy(p => p.Key, StringComparer.Ordinal).ToList();
    doc.Paths.Clear();
    foreach (var (path, item) in sorted) doc.Paths.Add(path, item);
    return Task.CompletedTask;
}));

// Browsers sign in with the cookie; AI clients and scripts send "Authorization: Bearer cmp_…" (personal API keys).
services.AddAuthentication("composa").AddPolicyScheme("composa", "Cookie or API key", o =>
    o.ForwardDefaultSelector = ctx => ApiKeyAuthenticationHandler.HasBearer(ctx.Request) ? ApiKeyAuthenticationHandler.SchemeName : CookieAuthenticationDefaults.AuthenticationScheme)
.AddScheme<AuthenticationSchemeOptions, ApiKeyAuthenticationHandler>(ApiKeyAuthenticationHandler.SchemeName, null)
.AddCookie(o =>
{
    o.Cookie.Name = "composa.auth";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Lax;
    o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
    o.ExpireTimeSpan = IdentityModule.CookieLifetime;
    o.SlidingExpiration = true;
    o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnValidatePrincipal = IdentityModule.ValidateSession; // "sign out everywhere" and password changes end older cookies
    o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = 403; return Task.CompletedTask; };
})
.AddGoogleSignIn(builder.Configuration); // only when Google:ClientId and Google:ClientSecret are set
services.AddAuthorizationBuilder().SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddPolicy("auth", http => RateLimitPartition.GetFixedWindowLimiter(
        PasswordThrottle.Network(http.Connection.RemoteIpAddress), // an IPv6 /64 counts as one address, or rotating within it dodges the limit
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = http.RequestServices.GetRequiredService<IConfiguration>().GetValue("RateLimit:AuthPerMinute", 10),
            Window = TimeSpan.FromMinutes(1),
        }));
    // Imports and exports: a few at a time across the whole server (memory), the rest wait briefly in line, then get 429.
    o.AddPolicy("heavy", http => RateLimitPartition.GetConcurrencyLimiter("heavy", _ => new ConcurrencyLimiterOptions
    {
        PermitLimit = http.RequestServices.GetRequiredService<IConfiguration>().GetValue("RateLimit:HeavyConcurrent", 2),
        QueueLimit = 8,
        QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
    }));
    // People search per client IP: finding someone takes a few tries, listing everyone takes thousands.
    o.AddPolicy("search", http => RateLimitPartition.GetFixedWindowLimiter("search:" + http.Connection.RemoteIpAddress,
        _ => new FixedWindowRateLimiterOptions { PermitLimit = http.RequestServices.GetRequiredService<IConfiguration>().GetValue("RateLimit:SearchPerMinute", 60), Window = TimeSpan.FromMinutes(1) }));
    // API-key traffic per client IP: caps key guessing and runaway agents. The MCP tools' own calls to /api are exempt.
    // Browser writes per client IP: a script with a session can't fill the disk or flood the activity log. Reads are free.
    // (Rate limits run before authentication, so they key on the IP, not the user.)
    o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(http =>
    {
        var ip = http.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        var config = http.RequestServices.GetRequiredService<IConfiguration>();
        if (SelfApi.IsInternal(http.Request)) return RateLimitPartition.GetNoLimiter("none");
        if (ApiKeyAuthenticationHandler.HasBearer(http.Request))
            return RateLimitPartition.GetFixedWindowLimiter(ip, _ => new FixedWindowRateLimiterOptions { PermitLimit = config.GetValue("RateLimit:ApiKeyPerMinute", 600), Window = TimeSpan.FromMinutes(1) });
        var m = http.Request.Method;
        if (HttpMethods.IsGet(m) || HttpMethods.IsHead(m) || HttpMethods.IsOptions(m)) return RateLimitPartition.GetNoLimiter("none");
        return RateLimitPartition.GetFixedWindowLimiter("write:" + ip, _ => new FixedWindowRateLimiterOptions { PermitLimit = config.GetValue("RateLimit:WritePerMinute", 300), Window = TimeSpan.FromMinutes(1) });
    });
});

var corsOrigins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [];
if (corsOrigins.Length > 0)
    services.AddCors(o => o.AddPolicy("web", p => p.WithOrigins(corsOrigins).AllowCredentials().AllowAnyHeader().AllowAnyMethod()));

// Containers: cookie-encryption keys must survive restarts and be shared by every instance, or everyone is signed out.
if (builder.Configuration["DataProtection:KeysPath"] is { Length: > 0 } keysPath)
    services.AddDataProtection().PersistKeysToFileSystem(new DirectoryInfo(keysPath)).SetApplicationName("Composa");

// Behind the web container's reverse proxy: take the client IP (rate limiting) and scheme (Secure cookies) from X-Forwarded-*.
// Only enable when the API is reachable solely through that proxy, because every proxy is trusted.
var behindProxy = builder.Configuration.GetValue<bool>("ForwardedHeaders:Enabled");
if (behindProxy)
    services.Configure<ForwardedHeadersOptions>(o =>
    {
        o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        o.KnownIPNetworks.Clear();
        o.KnownProxies.Clear();
    });

// JSON endpoints stay small; import and asset upload raise their own limit with RequestSizeLimit metadata.
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 2 * 1024 * 1024);

IdentityModule.UseAdminEmails(builder.Configuration);
services.AddIdentityModule().AddDesignSystemsModule().AddTokensModule().AddComponentsModule().AddDocsModule().AddAssetsModule().AddReleasesModule().AddMcpModule();

var app = builder.Build();

if (app.Configuration.GetValue<bool>("Database:MigrateOnStartup"))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync(); // EF takes a lock, so parallel instances are safe
}

if (behindProxy) app.UseForwardedHeaders();
app.UseExceptionHandler();
if (corsOrigins.Length > 0) app.UseCors("web");
// CSRF: SameSite=Lax still lets same-site pages (sibling subdomains, other localhost ports) post forms with the cookie.
// Browsers always send Sec-Fetch-Site; reject state changes that aren't same-origin or from a configured web origin.
app.Use(async (ctx, next) =>
{
    var site = ctx.Request.Headers["Sec-Fetch-Site"].ToString();
    if (!HttpMethods.IsGet(ctx.Request.Method) && !HttpMethods.IsHead(ctx.Request.Method) && !HttpMethods.IsOptions(ctx.Request.Method)
        && site is not ("" or "same-origin" or "none") && !corsOrigins.Contains(ctx.Request.Headers.Origin.ToString()))
    {
        ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
        await ctx.Response.WriteAsJsonAsync(new { title = "Cross-site request blocked", status = 403 });
        return;
    }
    await next();
});
if (app.Environment.IsDevelopment()) app.UseSwaggerUI(o => o.SwaggerEndpoint("/openapi/v1.json", "Composa API v1")); // before auth: it is middleware, not an endpoint
app.UseRateLimiter();
app.UseAuthentication();
app.UseApiKeyScopes();
app.UseAuthorization();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi().AllowAnonymous();
}

var api = app.MapGroup("/api");
api.MapGet("/health", async (AppDbContext db) => await db.Database.CanConnectAsync() ? Results.Ok(new { status = "ok" }) : Results.StatusCode(503))
    .AllowAnonymous().ExcludeFromDescription();
api.MapIdentityEndpoints();
api.MapDesignSystemsEndpoints();
api.MapTokensEndpoints();
api.MapComponentsEndpoints();
api.MapDocsEndpoints();
api.MapAssetsEndpoints();
api.MapReleasesEndpoints();
app.MapMcpEndpoints();

app.Run();

public partial class Program;
