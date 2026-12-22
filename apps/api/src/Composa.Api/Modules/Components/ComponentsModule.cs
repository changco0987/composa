using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.Components;

public class ComponentInput
{
    public string Name { get; set; } = "";
    public string Group { get; set; } = "";
    public string? Subtitle { get; set; }
    public int Height { get; set; }
    public string Readme { get; set; } = "";
    public string PreviewHtml { get; set; } = "";
}
public class ComponentUpdate : ComponentInput { public int Version { get; set; } }
public sealed record ComponentDto(Guid Id, string Name, string Group, string? Subtitle, int Height, string Readme, string PreviewHtml, int Version, DateTime UpdatedAt);
public sealed record StylesDto(string Css, int Version);
public sealed record SaveStylesRequest(string Css, int Version);

public static partial class ComponentsModule
{
    public const int MaxCss = 512 * 1024;
    [GeneratedRegex("^[A-Za-z0-9 _-]{1,100}$")] private static partial Regex NameRx();

    public static IServiceCollection AddComponentsModule(this IServiceCollection s) =>
        s.AddScoped<ISnapshotContributor, ComponentsContributor>().AddScoped<ISnapshotContributor, StylesContributor>();

    internal static List<string> Validate(ComponentInput c)
    {
        var e = new List<string>();
        if (c.Name is null || !NameRx().IsMatch(c.Name)) e.Add("Name may contain letters, digits, spaces, '_' and '-' (1-100 characters).");
        if (c.Group is null || c.Group.Length is < 1 or > 100) e.Add("Group must be 1-100 characters.");
        if (c.Subtitle?.Length > 200) e.Add("Subtitle must be at most 200 characters.");
        if (c.Height is < 40 or > 2000) e.Add("Height must be between 40 and 2000.");
        if (c.Readme is null || c.Readme.Length > 100 * 1024) e.Add("README must be at most 100 KB.");
        if (c.PreviewHtml is null || c.PreviewHtml.Length > 200 * 1024) e.Add("Preview HTML must be at most 200 KB.");
        return e;
    }

    private static ComponentDto ToDto(Component c) => new(c.Id, c.Name, c.Group, c.Subtitle, c.Height, c.Readme, c.PreviewHtml, c.Version, c.UpdatedAt);

    private static void Apply(Component c, ComponentInput i)
    {
        c.Name = i.Name; c.Group = i.Group; c.Subtitle = string.IsNullOrEmpty(i.Subtitle) ? null : i.Subtitle;
        c.Height = i.Height; c.Readme = i.Readme; c.PreviewHtml = i.PreviewHtml; c.UpdatedAt = DateTime.UtcNow;
    }

    internal sealed class ComponentsContributor(AppDbContext db) : ISnapshotContributor
    {
        public string Key => "components";

        public async Task<JsonNode> CaptureAsync(Guid dsId)
        {
            var rows = await db.Set<Component>().AsNoTracking().Where(c => c.DesignSystemId == dsId).OrderBy(c => c.Group).ThenBy(c => c.Name).ToListAsync();
            return new JsonArray(rows.Select(c => (JsonNode)new JsonObject
            {
                ["name"] = c.Name, ["group"] = c.Group, ["subtitle"] = c.Subtitle, ["height"] = c.Height, ["readme"] = c.Readme, ["previewHtml"] = c.PreviewHtml,
            }).ToArray());
        }

        public async Task RestoreAsync(Guid dsId, JsonNode part)
        {
            var items = part.Deserialize<List<ComponentInput>>(JsonSerializerOptions.Web) ?? throw new SnapshotValidationException("components must be an array.");
            foreach (var i in items)
                if (Validate(i) is { Count: > 0 } errs) throw new SnapshotValidationException($"Component \"{i.Name}\": {errs[0]}");
            if (items.Select(i => i.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count() != items.Count)
                throw new SnapshotValidationException("Component names must be unique.");
            var existing = await db.Set<Component>().Where(c => c.DesignSystemId == dsId).ToListAsync();
            var byName = existing.ToDictionary(c => c.Name, StringComparer.OrdinalIgnoreCase);
            foreach (var i in items)
            {
                if (byName.Remove(i.Name, out var row)) { Apply(row, i); row.Version++; }
                else { row = new Component { Id = Guid.NewGuid(), DesignSystemId = dsId }; Apply(row, i); db.Add(row); }
            }
            db.RemoveRange(byName.Values);
        }
    }

    internal sealed class StylesContributor(AppDbContext db) : ISnapshotContributor
    {
        public string Key => "styles";

        public async Task<JsonNode> CaptureAsync(Guid dsId) =>
            JsonValue.Create(await db.Set<ComponentStyles>().AsNoTracking().Where(s => s.DesignSystemId == dsId).Select(s => s.Css).SingleOrDefaultAsync() ?? "")!;

        public async Task RestoreAsync(Guid dsId, JsonNode part)
        {
            if (part is not JsonValue v || !v.TryGetValue<string>(out var css) || css.Length > MaxCss) throw new SnapshotValidationException("styles must be a string of at most 512 KB.");
            var row = await db.Set<ComponentStyles>().SingleOrDefaultAsync(s => s.DesignSystemId == dsId);
            if (row is null) db.Add(row = new ComponentStyles { DesignSystemId = dsId });
            else row.Version++;
            row.Css = css; row.UpdatedAt = DateTime.UtcNow;
        }
    }

    public static void MapComponentsEndpoints(this RouteGroupBuilder api)
    {
        var g = api.MapGroup("/design-systems/{id:guid}/draft").WithTags("Components");
        g.MapGet("/styles", GetStyles).RequireAccess(AccessLevel.Editor);
        g.MapPut("/styles", PutStyles).RequireAccess(AccessLevel.Editor).ProducesProblem(400).ProducesProblem(409);
        g.MapGet("/components", List).RequireAccess(AccessLevel.Editor);
        g.MapPost("/components", Create).RequireAccess(AccessLevel.Editor).ProducesProblem(400).ProducesProblem(409);
        g.MapPut("/components/{componentId:guid}", Update).RequireAccess(AccessLevel.Editor).ProducesProblem(400).ProducesProblem(409);
        g.MapDelete("/components/{componentId:guid}", Delete).RequireAccess(AccessLevel.Editor);
    }

    private static async Task<Ok<StylesDto>> GetStyles(Guid id, AppDbContext db)
    {
        var s = await db.Set<ComponentStyles>().AsNoTracking().SingleAsync(x => x.DesignSystemId == id);
        return TypedResults.Ok(new StylesDto(s.Css, s.Version));
    }

    private static async Task<Results<Ok<StylesDto>, ProblemHttpResult>> PutStyles(Guid id, SaveStylesRequest req, AppDbContext db, IDraftActivity activity)
    {
        if (req.Css is null || req.Css.Length > MaxCss) return Problems.BadRequest("CSS must be at most 512 KB.");
        var s = await db.Set<ComponentStyles>().SingleAsync(x => x.DesignSystemId == id);
        if (s.Version != req.Version) return Problems.EditConflict();
        s.Css = req.Css; s.Version++; s.UpdatedAt = DateTime.UtcNow;
        await activity.RecordAsync(id, "styles.update", "Updated shared styles");
        await db.SaveChangesAsync();
        return TypedResults.Ok(new StylesDto(s.Css, s.Version));
    }

    private static async Task<Ok<ComponentDto[]>> List(Guid id, AppDbContext db) =>
        TypedResults.Ok((await db.Set<Component>().AsNoTracking().Where(c => c.DesignSystemId == id).OrderBy(c => c.Group).ThenBy(c => c.Name).ToListAsync()).Select(ToDto).ToArray());

    private static async Task<Results<Created<ComponentDto>, ProblemHttpResult>> Create(Guid id, ComponentInput input, AppDbContext db, IDraftActivity activity)
    {
        if (Validate(input) is { Count: > 0 } errs) return Problems.Invalid(errs);
        if (await db.Set<Component>().AnyAsync(c => c.DesignSystemId == id && c.Name == input.Name)) return Problems.Conflict("Name taken", $"A component named \"{input.Name}\" already exists.");
        if (await db.Set<Component>().CountAsync(c => c.DesignSystemId == id) >= Quotas.ComponentsPerSystem)
            return Problems.BadRequest($"A design system can have at most {Quotas.ComponentsPerSystem} components.");
        var c = new Component { Id = Guid.NewGuid(), DesignSystemId = id };
        Apply(c, input);
        db.Add(c);
        await activity.RecordAsync(id, "component.create", $"Created component {c.Name}");
        await db.SaveChangesAsync();
        return TypedResults.Created($"/api/design-systems/{id}/draft/components/{c.Id}", ToDto(c));
    }

    private static async Task<Results<Ok<ComponentDto>, ProblemHttpResult>> Update(Guid id, Guid componentId, ComponentUpdate input, AppDbContext db, IDraftActivity activity)
    {
        if (Validate(input) is { Count: > 0 } errs) return Problems.Invalid(errs);
        var c = await db.Set<Component>().SingleOrDefaultAsync(x => x.DesignSystemId == id && x.Id == componentId);
        if (c is null) return Problems.NotFound("Component not found");
        if (c.Version != input.Version) return Problems.EditConflict();
        if (await db.Set<Component>().AnyAsync(x => x.DesignSystemId == id && x.Id != componentId && x.Name == input.Name)) return Problems.Conflict("Name taken", $"A component named \"{input.Name}\" already exists.");
        Apply(c, input);
        c.Version++;
        await activity.RecordAsync(id, "component.update", $"Updated component {c.Name}");
        await db.SaveChangesAsync();
        return TypedResults.Ok(ToDto(c));
    }

    private static async Task<NoContent> Delete(Guid id, Guid componentId, AppDbContext db, IDraftActivity activity)
    {
        var c = await db.Set<Component>().SingleOrDefaultAsync(x => x.DesignSystemId == id && x.Id == componentId);
        if (c is null) return TypedResults.NoContent();
        db.Remove(c);
        await activity.RecordAsync(id, "component.delete", $"Deleted component {c.Name}");
        await db.SaveChangesAsync();
        return TypedResults.NoContent();
    }
}
