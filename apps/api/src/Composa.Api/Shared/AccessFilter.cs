using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Modules.Identity.Contracts;

namespace Composa.Api.Shared;

public sealed record AccessRequirement(AccessLevel Minimum);

/// <summary>
/// The one access check for every /design-systems/{id}/... endpoint: None -> 404 (existence hidden), below the minimum -> 403.
/// A test asserts every route with an {id} carries this requirement.
/// </summary>
public static class AccessFilter
{
    private const string ItemKey = "access-level";

    public static TBuilder RequireAccess<TBuilder>(this TBuilder builder, AccessLevel minimum) where TBuilder : IEndpointConventionBuilder
    {
        builder.WithMetadata(new AccessRequirement(minimum));
        builder.AddEndpointFilter(async (ctx, next) =>
        {
            var http = ctx.HttpContext;
            if (http.GetRouteValue("id") is not string raw || !Guid.TryParse(raw, out var id)) return Problems.NotFound();
            var level = await http.RequestServices.GetRequiredService<IDesignSystemAccess>()
                .GetLevelAsync(id, http.RequestServices.GetRequiredService<ICurrentUser>().Id, http.RequestAborted);
            if (level == AccessLevel.None) return Problems.NotFound();
            if (level < minimum) return Problems.Forbidden();
            http.Items[ItemKey] = level;
            return await next(ctx);
        });
        return builder.ProducesProblem(403).ProducesProblem(404);
    }

    public static AccessLevel AccessLevelOf(this HttpContext http) => (AccessLevel)http.Items[ItemKey]!;

}
