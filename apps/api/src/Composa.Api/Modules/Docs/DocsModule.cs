using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Composa.Api.Modules.Docs;

public class DocPage
{
    public Guid Id { get; set; }
    public Guid DesignSystemId { get; set; }
    public string Slug { get; set; } = "";
    public string Title { get; set; } = "";
    public string Markdown { get; set; } = "";
    public int Order { get; set; }
    public int Version { get; set; } = 1;
    public DateTime UpdatedAt { get; set; }
}

public class DocPageConfiguration : IEntityTypeConfiguration<DocPage>
{
    public void Configure(EntityTypeBuilder<DocPage> b)
    {
        b.ToTable("DocPages");
        b.HasKey(x => x.Id);
        b.Property(x => x.Slug).HasMaxLength(100).IsRequired();
        b.Property(x => x.Title).HasMaxLength(200).IsRequired();
        b.Property(x => x.Markdown).HasColumnType("longtext");
        b.Property(x => x.Order).HasColumnName("Order");
        b.Property(x => x.Version).IsConcurrencyToken();
        b.HasIndex(x => new { x.DesignSystemId, x.Slug }).IsUnique();
    }
}

public class DocPageInput
{
    public string Slug { get; set; } = "";
    public string Title { get; set; } = "";
    public string Markdown { get; set; } = "";
    public int Order { get; set; }
}
public class DocPageUpdate : DocPageInput { public int Version { get; set; } }
public sealed record DocPageDto(Guid Id, string Slug, string Title, string Markdown, int Order, int Version, DateTime UpdatedAt);

public static partial class DocsModule
{
    [GeneratedRegex("^[a-z0-9][a-z0-9-]{0,99}$")] private static partial Regex SlugRx();

    public static IServiceCollection AddDocsModule(this IServiceCollection s) => s.AddScoped<ISnapshotContributor, DocsContributor>();

    internal static List<string> Validate(DocPageInput d)
    {
        var e = new List<string>();
        if (d.Slug is null || !SlugRx().IsMatch(d.Slug)) e.Add("Slug must match ^[a-z0-9][a-z0-9-]{0,99}$.");
        if (d.Title is null || d.Title.Length is < 1 or > 200) e.Add("Title must be 1-200 characters.");
        if (d.Markdown is null || d.Markdown.Length > 200 * 1024) e.Add("Markdown must be at most 200 KB.");
        return e;
    }

    private static DocPageDto ToDto(DocPage p) => new(p.Id, p.Slug, p.Title, p.Markdown, p.Order, p.Version, p.UpdatedAt);

    private static void Apply(DocPage p, DocPageInput i) { p.Slug = i.Slug; p.Title = i.Title; p.Markdown = i.Markdown; p.Order = i.Order; p.UpdatedAt = DateTime.UtcNow; }

    internal sealed class DocsContributor(AppDbContext db) : ISnapshotContributor
    {
        public string Key => "docs";

        public async Task<JsonNode> CaptureAsync(Guid dsId)
        {
            var rows = await db.Set<DocPage>().AsNoTracking().Where(p => p.DesignSystemId == dsId).OrderBy(p => p.Order).ThenBy(p => p.Title).ToListAsync();
            return new JsonArray(rows.Select(p => (JsonNode)new JsonObject { ["slug"] = p.Slug, ["title"] = p.Title, ["markdown"] = p.Markdown, ["order"] = p.Order }).ToArray());
        }

        public async Task RestoreAsync(Guid dsId, JsonNode part)
        {
            var items = part.Deserialize<List<DocPageInput>>(JsonSerializerOptions.Web) ?? throw new SnapshotValidationException("docs must be an array.");
            foreach (var i in items)
                if (Validate(i) is { Count: > 0 } errs) throw new SnapshotValidationException($"Doc \"{i.Slug}\": {errs[0]}");
            if (items.Select(i => i.Slug).Distinct().Count() != items.Count) throw new SnapshotValidationException("Doc slugs must be unique.");
            var byslug = (await db.Set<DocPage>().Where(p => p.DesignSystemId == dsId).ToListAsync()).ToDictionary(p => p.Slug, StringComparer.OrdinalIgnoreCase);
            foreach (var i in items)
            {
                if (byslug.Remove(i.Slug, out var row)) { Apply(row, i); row.Version++; }
                else { row = new DocPage { Id = Guid.NewGuid(), DesignSystemId = dsId }; Apply(row, i); db.Add(row); }
            }
            db.RemoveRange(byslug.Values);
        }
    }

    public static void MapDocsEndpoints(this RouteGroupBuilder api)
    {
        var g = api.MapGroup("/design-systems/{id:guid}/draft/docs").WithTags("Docs");
        g.MapGet("", List).RequireAccess(AccessLevel.Editor);
        g.MapPost("", Create).RequireAccess(AccessLevel.Editor).ProducesProblem(400).ProducesProblem(409);
        g.MapPut("/{pageId:guid}", Update).RequireAccess(AccessLevel.Editor).ProducesProblem(400).ProducesProblem(409);
        g.MapDelete("/{pageId:guid}", Delete).RequireAccess(AccessLevel.Editor);
    }

    private static async Task<Ok<DocPageDto[]>> List(Guid id, AppDbContext db) =>
        TypedResults.Ok((await db.Set<DocPage>().AsNoTracking().Where(p => p.DesignSystemId == id).OrderBy(p => p.Order).ThenBy(p => p.Title).ToListAsync()).Select(ToDto).ToArray());

    private static async Task<Results<Created<DocPageDto>, ProblemHttpResult>> Create(Guid id, DocPageInput input, AppDbContext db, IDraftActivity activity)
    {
        if (Validate(input) is { Count: > 0 } errs) return Problems.Invalid(errs);
        if (await db.Set<DocPage>().AnyAsync(p => p.DesignSystemId == id && p.Slug == input.Slug)) return Problems.Conflict("Slug taken", $"A page with slug \"{input.Slug}\" already exists.");
        if (await db.Set<DocPage>().CountAsync(p => p.DesignSystemId == id) >= Quotas.DocsPerSystem)
            return Problems.BadRequest($"A design system can have at most {Quotas.DocsPerSystem} pages.");
        var p = new DocPage { Id = Guid.NewGuid(), DesignSystemId = id };
        Apply(p, input);
        db.Add(p);
        await activity.RecordAsync(id, "doc.create", $"Created page {p.Title}");
        await db.SaveChangesAsync();
        return TypedResults.Created($"/api/design-systems/{id}/draft/docs/{p.Id}", ToDto(p));
    }

    private static async Task<Results<Ok<DocPageDto>, ProblemHttpResult>> Update(Guid id, Guid pageId, DocPageUpdate input, AppDbContext db, IDraftActivity activity)
    {
        if (Validate(input) is { Count: > 0 } errs) return Problems.Invalid(errs);
        var p = await db.Set<DocPage>().SingleOrDefaultAsync(x => x.DesignSystemId == id && x.Id == pageId);
        if (p is null) return Problems.NotFound("Page not found");
        if (p.Version != input.Version) return Problems.EditConflict();
        if (await db.Set<DocPage>().AnyAsync(x => x.DesignSystemId == id && x.Id != pageId && x.Slug == input.Slug)) return Problems.Conflict("Slug taken", $"A page with slug \"{input.Slug}\" already exists.");
        Apply(p, input);
        p.Version++;
        await activity.RecordAsync(id, "doc.update", $"Updated page {p.Title}");
        await db.SaveChangesAsync();
        return TypedResults.Ok(ToDto(p));
    }

    private static async Task<NoContent> Delete(Guid id, Guid pageId, AppDbContext db, IDraftActivity activity)
    {
        var p = await db.Set<DocPage>().SingleOrDefaultAsync(x => x.DesignSystemId == id && x.Id == pageId);
        if (p is null) return TypedResults.NoContent();
        db.Remove(p);
        await activity.RecordAsync(id, "doc.delete", $"Deleted page {p.Title}");
        await db.SaveChangesAsync();
        return TypedResults.NoContent();
    }
}
