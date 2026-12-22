using System.Text.Json.Nodes;
using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Modules.Tokens.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Composa.Api.Modules.Tokens;

public class TokenSet
{
    public Guid Id { get; set; }
    public Guid DesignSystemId { get; set; }
    public string Document { get; set; } = "{}";
    public int Version { get; set; } = 1;
    public DateTime UpdatedAt { get; set; }
}

public class TokenSetConfiguration : IEntityTypeConfiguration<TokenSet>
{
    public void Configure(EntityTypeBuilder<TokenSet> b)
    {
        b.ToTable("TokenSets");
        b.HasKey(x => x.Id);
        b.Property(x => x.Document).HasColumnType("json");
        b.Property(x => x.Version).IsConcurrencyToken();
        b.HasIndex(x => x.DesignSystemId).IsUnique();
    }
}

public sealed record TokensDto(JsonNode Document, int Version);
public sealed record SaveTokensRequest(JsonNode Document, int Version);

internal sealed class TokensContributor(AppDbContext db) : ISnapshotContributor
{
    public string Key => "tokens";

    public async Task<JsonNode> CaptureAsync(Guid dsId) =>
        JsonNode.Parse((await db.Set<TokenSet>().AsNoTracking().SingleAsync(t => t.DesignSystemId == dsId)).Document)!;

    public async Task RestoreAsync(Guid dsId, JsonNode part)
    {
        var errors = TokenDocumentValidator.Validate(part, checkCss: false); // older releases may hold values the editor now refuses
        if (errors.Count > 0) throw new SnapshotValidationException("Invalid tokens: " + string.Join("; ", errors.Take(5)));
        var row = await db.Set<TokenSet>().SingleOrDefaultAsync(t => t.DesignSystemId == dsId);
        if (row is null) db.Add(row = new TokenSet { Id = Guid.NewGuid(), DesignSystemId = dsId });
        else row.Version++;
        row.Document = part.ToJsonString();
        row.UpdatedAt = DateTime.UtcNow;
    }
}

public static class TokensModule
{
    public static IServiceCollection AddTokensModule(this IServiceCollection s) =>
        s.AddScoped<ISnapshotContributor, TokensContributor>();

    public static void MapTokensEndpoints(this RouteGroupBuilder api)
    {
        var g = api.MapGroup("/design-systems/{id:guid}/draft/tokens").WithTags("Tokens");
        g.MapGet("", Get).RequireAccess(AccessLevel.Editor);
        g.MapPut("", Put).RequireAccess(AccessLevel.Editor).ProducesProblem(400).ProducesProblem(409);
    }

    private static async Task<Ok<TokensDto>> Get(Guid id, AppDbContext db)
    {
        var t = await db.Set<TokenSet>().AsNoTracking().SingleAsync(x => x.DesignSystemId == id);
        return TypedResults.Ok(new TokensDto(JsonNode.Parse(t.Document)!, t.Version));
    }

    private static async Task<Results<Ok<TokensDto>, ProblemHttpResult>> Put(Guid id, SaveTokensRequest req, AppDbContext db, IDraftActivity activity)
    {
        var errors = TokenDocumentValidator.Validate(req.Document);
        if (errors.Count > 0) return Problems.Invalid(errors);
        var t = await db.Set<TokenSet>().SingleAsync(x => x.DesignSystemId == id);
        if (t.Version != req.Version) return Problems.EditConflict();
        t.Document = req.Document.ToJsonString();
        t.Version++;
        t.UpdatedAt = DateTime.UtcNow;
        await activity.RecordAsync(id, "tokens.update", "Updated tokens");
        await db.SaveChangesAsync();
        return TypedResults.Ok(new TokensDto(req.Document, t.Version));
    }
}
