using Microsoft.Extensions.DependencyInjection;
using Composa.Api.Shared;
using Composa.Api.Tests.Support;
using Microsoft.AspNetCore.Routing;

namespace Composa.Api.Tests;

public class EndpointCoverageTests
{
    [Fact]
    public void Every_endpoint_under_a_design_system_has_an_access_requirement()
    {
        using var factory = ApiFixture.Create("Server=127.0.0.1;Database=never_connected"); // building the host must not touch the DB
        var endpoints = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Where(e => e.RoutePattern.RawText!.Contains("/design-systems/{id")).ToList();
        Assert.True(endpoints.Count > 30);
        var missing = endpoints.Where(e => e.Metadata.GetMetadata<AccessRequirement>() is null).Select(e => $"{e.Metadata.GetMetadata<Microsoft.AspNetCore.Routing.HttpMethodMetadata>()?.HttpMethods.FirstOrDefault()} {e.RoutePattern.RawText}").ToList();
        Assert.Empty(missing);
    }
}
