using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Composa.Api.Modules.Assets.Contracts;
using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Composa.Api.Modules.Assets;

public class Asset
{
    public Guid Id { get; set; }
    public Guid DesignSystemId { get; set; }
    public string Group { get; set; } = "";
    public string FileName { get; set; } = "";
    public string ContentType { get; set; } = "";
    public int Size { get; set; }
    public string Sha256 { get; set; } = "";
}

public class AssetBlob
{
    public Guid DesignSystemId { get; set; }
    public string Sha256 { get; set; } = "";
    public byte[] Bytes { get; set; } = [];
}

public class AssetConfiguration : IEntityTypeConfiguration<Asset>
{
    public void Configure(EntityTypeBuilder<Asset> b)
    {
        b.ToTable("Assets");
        b.HasKey(x => x.Id);
        b.Property(x => x.Group).HasMaxLength(100).IsRequired();
        b.Property(x => x.FileName).HasMaxLength(255).IsRequired();
        b.Property(x => x.ContentType).HasMaxLength(100).IsRequired();
        b.Property(x => x.Sha256).HasMaxLength(64).IsRequired();
        b.HasIndex(x => new { x.DesignSystemId, x.Group, x.FileName }).IsUnique();
    }
}

public class AssetBlobConfiguration : IEntityTypeConfiguration<AssetBlob>
{
    public void Configure(EntityTypeBuilder<AssetBlob> b)
    {
        b.ToTable("AssetBlobs");
        b.HasKey(x => new { x.DesignSystemId, x.Sha256 });
        b.Property(x => x.Sha256).HasMaxLength(64);
        b.Property(x => x.Bytes).HasColumnType("longblob");
    }
}

public sealed record AssetDto(Guid Id, string Group, string FileName, string ContentType, int Size, string Sha256);

public static class AssetsModule
{
    public static IServiceCollection AddAssetsModule(this IServiceCollection s) =>
        s.AddScoped<ISnapshotContributor, AssetsContributor>().AddScoped<IAssetBlobs, AssetBlobs>();

    private static AssetDto ToDto(Asset a) => new(a.Id, a.Group, a.FileName, a.ContentType, a.Size, a.Sha256);

    internal sealed class AssetBlobs(AppDbContext db) : IAssetBlobs
    {
        public async Task<string> AddAsync(Guid dsId, byte[] bytes)
        {
            var sha = Convert.ToHexStringLower(SHA256.HashData(bytes));
            var known = db.Set<AssetBlob>().Local.Any(b => b.DesignSystemId == dsId && b.Sha256 == sha)
                || await db.Set<AssetBlob>().AnyAsync(b => b.DesignSystemId == dsId && b.Sha256 == sha);
            if (!known) db.Add(new AssetBlob { DesignSystemId = dsId, Sha256 = sha, Bytes = bytes });
            return sha;
        }

        public Task<byte[]?> GetAsync(Guid dsId, string sha256) =>
            db.Set<AssetBlob>().AsNoTracking().Where(b => b.DesignSystemId == dsId && b.Sha256 == sha256).Select(b => (byte[]?)b.Bytes).SingleOrDefaultAsync();
    }

    internal sealed class AssetsContributor(AppDbContext db) : ISnapshotContributor
    {
        public string Key => "assets";

        public async Task<JsonNode> CaptureAsync(Guid dsId)
        {
            var rows = await db.Set<Asset>().AsNoTracking().Where(a => a.DesignSystemId == dsId).OrderBy(a => a.Group).ThenBy(a => a.FileName).ToListAsync();
            return new JsonArray(rows.Select(a => (JsonNode)new JsonObject
            {
                ["group"] = a.Group, ["fileName"] = a.FileName, ["contentType"] = a.ContentType, ["size"] = a.Size, ["sha256"] = a.Sha256,
            }).ToArray());
        }

        public async Task RestoreAsync(Guid dsId, JsonNode part)
        {
            if (part is not JsonArray arr) throw new SnapshotValidationException("assets must be an array.");
            var existing = (await db.Set<Asset>().Where(a => a.DesignSystemId == dsId).ToListAsync()).ToDictionary(a => (a.Group, a.FileName));
            var seen = new HashSet<(string, string)>();
            foreach (var n in arr)
            {
                var group = (string?)n?["group"]; var file = (string?)n?["fileName"]; var type = (string?)n?["contentType"];
                var sha = (string?)n?["sha256"]; var size = (int?)n?["size"];
                if (group is null || file is null || type is null || sha is null || size is null || file.Length > 255 || group.Length is < 1 or > 100)
                    throw new SnapshotValidationException("Invalid asset entry.");
                if (!seen.Add((group, file))) throw new SnapshotValidationException($"Duplicate asset {group}/{file}.");
                var hasBlob = db.Set<AssetBlob>().Local.Any(b => b.DesignSystemId == dsId && b.Sha256 == sha)
                    || await db.Set<AssetBlob>().AnyAsync(b => b.DesignSystemId == dsId && b.Sha256 == sha);
                if (!hasBlob) throw new SnapshotValidationException($"Asset {group}/{file} has no stored content.");
                if (!existing.Remove((group, file), out var row)) db.Add(row = new Asset { Id = Guid.NewGuid(), DesignSystemId = dsId, Group = group, FileName = file });
                row.ContentType = type; row.Size = size.Value; row.Sha256 = sha;
            }
            db.RemoveRange(existing.Values); // blobs stay: releases may still reference them
        }
    }

    public static void MapAssetsEndpoints(this RouteGroupBuilder api)
    {
        var g = api.MapGroup("/design-systems/{id:guid}/draft/assets").WithTags("Assets");
        g.MapGet("", List).RequireAccess(AccessLevel.Editor);
        g.MapPost("", Upload).RequireAccess(AccessLevel.Editor).DisableAntiforgery()
            .WithMetadata(new RequestSizeLimitAttribute(AssetRules.MaxBytes + 64 * 1024))
            .ProducesProblem(400).ProducesProblem(409).ProducesProblem(413);
        g.MapDelete("/{assetId:guid}", Delete).RequireAccess(AccessLevel.Editor);
        g.MapGet("/{assetId:guid}/content", Content).RequireAccess(AccessLevel.Editor).Produces<byte[]>(200, "application/octet-stream");
    }

    private static async Task<Ok<AssetDto[]>> List(Guid id, AppDbContext db) =>
        TypedResults.Ok((await db.Set<Asset>().AsNoTracking().Where(a => a.DesignSystemId == id).OrderBy(a => a.Group).ThenBy(a => a.FileName).ToListAsync()).Select(ToDto).ToArray());

    private static async Task<Results<Created<AssetDto>, ProblemHttpResult>> Upload(Guid id, IFormFile file, [FromForm] string group, AppDbContext db, IAssetBlobs blobs, IDraftActivity activity)
    {
        group = (group ?? "").Trim();
        var fileName = Path.GetFileName((file.FileName ?? "").Replace('\\', '/'));
        if (!AssetRules.IsSafeName(group, 100)) return Problems.BadRequest("Group must be 1-100 characters without slashes, quotes or control characters.");
        if (!AssetRules.IsSafeName(fileName, 255)) return Problems.BadRequest("File name must be 1-255 characters without quotes or control characters.");
        if (AssetRules.ContentTypeFor(fileName) is not { } type) return Problems.BadRequest("File type not allowed. Use svg, png, jpg, webp, gif or woff2.");
        if (file.Length > AssetRules.MaxBytes) return Problems.BadRequest("Asset is larger than 2 MB.");
        if (await db.Set<Asset>().AnyAsync(a => a.DesignSystemId == id && a.Group == group && a.FileName == fileName))
            return Problems.Conflict("Already exists", $"{group}/{fileName} already exists.");
        var assets = db.Set<Asset>().Where(a => a.DesignSystemId == id);
        if (await assets.CountAsync() >= Quotas.AssetsPerSystem) return Problems.BadRequest($"A design system can have at most {Quotas.AssetsPerSystem} assets.");
        if (await assets.SumAsync(a => (long)a.Size) + file.Length > Quotas.AssetBytesPerSystem) return Problems.BadRequest($"A design system's assets can total at most {Quotas.AssetBytesPerSystem / 1024 / 1024} MB.");

        await using var ms = new MemoryStream();
        await file.CopyToAsync(ms);
        var bytes = ms.ToArray();
        var asset = new Asset { Id = Guid.NewGuid(), DesignSystemId = id, Group = group, FileName = fileName, ContentType = type, Size = bytes.Length, Sha256 = await blobs.AddAsync(id, bytes) };
        db.Add(asset);
        await activity.RecordAsync(id, "asset.create", $"Uploaded {group}/{fileName}");
        await db.SaveChangesAsync();
        return TypedResults.Created($"/api/design-systems/{id}/draft/assets/{asset.Id}/content", ToDto(asset));
    }

    private static async Task<NoContent> Delete(Guid id, Guid assetId, AppDbContext db, IDraftActivity activity)
    {
        var a = await db.Set<Asset>().SingleOrDefaultAsync(x => x.DesignSystemId == id && x.Id == assetId);
        if (a is null) return TypedResults.NoContent();
        db.Remove(a);
        await activity.RecordAsync(id, "asset.delete", $"Deleted {a.Group}/{a.FileName}");
        await db.SaveChangesAsync();
        return TypedResults.NoContent();
    }

    private static async Task<Results<FileContentHttpResult, ProblemHttpResult>> Content(Guid id, Guid assetId, HttpContext http, AppDbContext db, IAssetBlobs blobs)
    {
        var a = await db.Set<Asset>().AsNoTracking().SingleOrDefaultAsync(x => x.DesignSystemId == id && x.Id == assetId);
        if (a is null || await blobs.GetAsync(id, a.Sha256) is not { } bytes) return Problems.NotFound("Asset not found");
        AssetRules.ApplyServingHeaders(http.Response, a.ContentType, a.FileName);
        return TypedResults.File(bytes, a.ContentType);
    }
}
