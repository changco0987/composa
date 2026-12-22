using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Modules.Identity.Contracts;

namespace Composa.Api.Shared;

public sealed record AccessRequirement(AccessLevel Minimum);
/// <summary>Marks a change that stays allowed while the design system is archived (restoring it, deleting it).</summary>
public sealed record AllowWhenArchived;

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
            // Archived: every change an editor or owner could make is refused, except the ones marked AllowWhenArchived.
            // A soft lock: a write that passed this check just before the archive committed still lands.
            if (minimum >= AccessLevel.Editor && !HttpMethods.IsGet(http.Request.Method) && !HttpMethods.IsHead(http.Request.Method)
                && http.GetEndpoint()?.Metadata.GetMetadata<AllowWhenArchived>() is null
                && await http.RequestServices.GetRequiredService<IDesignSystemAccess>().IsArchivedAsync(id, http.RequestAborted))
                return Problems.Conflict("Archived", "This design system is archived. Restore it to make changes.");
            http.Items[ItemKey] = level;
            return await next(ctx);
        });
        return builder.ProducesProblem(403).ProducesProblem(404).ProducesProblem(409);
    }

    public static TBuilder AllowWhenArchived<TBuilder>(this TBuilder builder) where TBuilder : IEndpointConventionBuilder =>
        builder.WithMetadata(new AllowWhenArchived());

    public static AccessLevel AccessLevelOf(this HttpContext http) => (AccessLevel)http.Items[ItemKey]!;

}
