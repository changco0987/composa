using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Composa.Api.Modules.Assets.Contracts;
using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Modules.Releases.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.Releases;

public sealed record ReleaseSummary(int Number, string Notes, Guid PublishedById, string PublishedByName, DateTime PublishedAt);
public sealed record PublishRequest(string Notes);
public sealed record ReleaseDetail(ReleaseSummary Release, JsonNode Snapshot);
/// <summary>What a zip would import, without creating anything. Assets carry their hash but no bytes.</summary>
public sealed record ImportPreview(string Name, JsonObject Snapshot, string[] Ignored);
public sealed record CopyRequest(string? Name, int? Release);

internal sealed class ReleaseInfo(AppDbContext db) : IReleaseInfo
{
    public Task<bool> HasReleaseAsync(Guid dsId, CancellationToken ct = default) => db.Set<ReleaseVersion>().AnyAsync(r => r.DesignSystemId == dsId, ct);

    public async Task<Dictionary<Guid, LatestRelease>> GetLatestAsync(IReadOnlyCollection<Guid> ids, CancellationToken ct = default) =>
        await db.Set<ReleaseVersion>().AsNoTracking().Where(r => ids.Contains(r.DesignSystemId)).GroupBy(r => r.DesignSystemId)
            .Select(g => new { g.Key, Number = g.Max(r => r.Number), At = g.Max(r => r.PublishedAt) })
            .ToDictionaryAsync(x => x.Key, x => new LatestRelease(x.Number, x.At), ct);
}

public static class ReleasesModule
{

    public static IServiceCollection AddReleasesModule(this IServiceCollection s) => s.AddScoped<IReleaseInfo, ReleaseInfo>();

    public static void MapReleasesEndpoints(this RouteGroupBuilder api)
    {
        var zipLimit = new RequestSizeLimitAttribute(ZipImporter.MaxZipBytes + 1024 * 1024);
        // Imports and exports hold a whole design system in memory: only a few at a time across the server ("heavy" in Program.cs).
        api.MapPost("/design-systems/import", Import).WithTags("Design systems").DisableAntiforgery().WithMetadata(zipLimit).RequireRateLimiting("heavy")
            .ProducesProblem(400).ProducesProblem(413).ProducesProblem(429);
        api.MapPost("/design-systems/import/preview", ImportPreviewEndpoint).WithTags("Design systems").DisableAntiforgery().WithMetadata(zipLimit).RequireRateLimiting("heavy")
            .ProducesProblem(400).ProducesProblem(413).ProducesProblem(429);
        api.MapPost("/design-systems/{id:guid}/draft/import", ImportIntoDraft).WithTags("Releases").DisableAntiforgery().WithMetadata(zipLimit).RequireRateLimiting("heavy")
            .RequireAccess(AccessLevel.Editor).ProducesProblem(400).ProducesProblem(413).ProducesProblem(429);
        // Reader so viewers can copy a published version; copying the draft is checked for Editor inside.
        api.MapPost("/design-systems/{id:guid}/copy", Copy).WithTags("Design systems").RequireAccess(AccessLevel.Reader).ProducesProblem(400);

        var d = api.MapGroup("/design-systems/{id:guid}/draft").WithTags("Releases");
        d.MapGet("/snapshot", DraftSnapshot).RequireAccess(AccessLevel.Editor);
        d.MapGet("/export.zip", DraftExport).RequireAccess(AccessLevel.Editor).RequireRateLimiting("heavy").Produces<byte[]>(200, "application/zip").ProducesProblem(429);

        var r = api.MapGroup("/design-systems/{id:guid}/releases").WithTags("Releases");
        r.MapGet("", List).RequireAccess(AccessLevel.Reader);
        r.MapPost("", Publish).RequireAccess(AccessLevel.Editor).ProducesProblem(400).ProducesProblem(409);
        r.MapGet("/{number:int}", Get).RequireAccess(AccessLevel.Reader);
        r.MapGet("/{number:int}/assets/{sha256}", Asset).RequireAccess(AccessLevel.Reader).Produces<byte[]>(200, "application/octet-stream");
        r.MapGet("/{number:int}/export.zip", Export).RequireAccess(AccessLevel.Reader).RequireRateLimiting("heavy").Produces<byte[]>(200, "application/zip").ProducesProblem(429);
        r.MapPost("/{number:int}/restore", Restore).RequireAccess(AccessLevel.Editor).ProducesProblem(400);
    }

    private static async Task<JsonObject> BuildSnapshot(Guid id, IDesignSystemCatalog catalog, IEnumerable<ISnapshotContributor> contributors)
    {
        var info = await catalog.GetAsync(id) ?? throw new InvalidOperationException("Design system missing");
        var snap = new JsonObject { ["format"] = 1, ["name"] = info.Name, ["description"] = info.Description };
        foreach (var c in contributors) snap[c.Key] = await c.CaptureAsync(id);
        return snap;
    }

    private static async Task ApplySnapshot(Guid id, JsonNode snapshot, IEnumerable<ISnapshotContributor> contributors)
    {
        if ((int?)snapshot["format"] != 1) throw new SnapshotValidationException("Unsupported snapshot format.");
        foreach (var c in contributors)
            await c.RestoreAsync(id, snapshot[c.Key] ?? throw new SnapshotValidationException($"Snapshot is missing \"{c.Key}\"."));
    }

    private static string FileName(JsonNode snapshot, string suffix) =>
        new string(((string?)snapshot["name"] ?? "design-system").Select(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_' ? ch : '-').ToArray()) + suffix + ".zip";

    private static async Task<(ImportedSystem? Imp, ProblemHttpResult? Error)> ReadZip(IFormFile? file)
    {
        if (file is null || file.Length == 0) return (null, Problems.BadRequest("Choose a zip file."));
        if (file.Length > ZipImporter.MaxZipBytes) return (null, Problems.BadRequest("The zip is larger than 20 MB."));
        try
        {
            await using var s = file.OpenReadStream();
            var imp = ZipImporter.Parse(s);
            return imp.Tokens is null ? (null, Problems.BadRequest("tokens.json was not found in the zip.")) : (imp, null);
        }
        catch (ImportException ex) { return (null, Problems.BadRequest(ex.Message)); }
        catch (InvalidDataException) { return (null, Problems.BadRequest("The zip archive is corrupt.")); }
    }

    /// <summary>The requested name, else the zip's title, else the tokens' name, else the file name.</summary>
    private static string NameFor(ImportedSystem imp, string? fileName, string? requested)
    {
        var name = (requested is { Length: > 0 } ? requested
            : imp.Title ?? ((imp.Tokens as JsonObject)?["name"] is JsonValue v && v.TryGetValue<string>(out var tn) ? tn : null) ?? "").Trim();
        if (name.Length == 0) name = Path.GetFileNameWithoutExtension(fileName ?? "") is { Length: > 0 } f ? f : "Imported design system";
        return name.Length > 100 ? name[..100] : name;
    }

    /// <summary>The import as a snapshot. <paramref name="store"/> keeps each asset's bytes and returns its hash (or only hashes, for a preview).</summary>
    private static async Task<JsonObject> ToSnapshot(ImportedSystem imp, string name, Func<byte[], Task<string>> store)
    {
        var assets = new JsonArray();
        foreach (var a in imp.Assets)
            assets.Add(new JsonObject { ["group"] = a.Group, ["fileName"] = a.FileName, ["contentType"] = a.ContentType, ["size"] = a.Bytes.Length, ["sha256"] = await store(a.Bytes) });
        return new JsonObject
        {
            ["format"] = 1, ["name"] = name, ["description"] = "", ["tokens"] = imp.Tokens!.DeepClone(), ["styles"] = imp.Styles,
            ["components"] = new JsonArray(imp.Components.Select(c => (JsonNode)new JsonObject
                { ["name"] = c.Name, ["group"] = c.Group, ["subtitle"] = c.Subtitle, ["height"] = c.Height, ["readme"] = c.Readme, ["previewHtml"] = c.PreviewHtml }).ToArray()),
            ["docs"] = new JsonArray(imp.Docs.Select(d => (JsonNode)new JsonObject { ["slug"] = d.Slug, ["title"] = d.Title, ["markdown"] = d.Markdown, ["order"] = d.Order }).ToArray()),
            ["assets"] = assets,
        };
    }

    private static Task<string> HashOnly(byte[] bytes) => Task.FromResult(Convert.ToHexStringLower(SHA256.HashData(bytes)));

    private static async Task<Results<Ok<ImportPreview>, ProblemHttpResult>> ImportPreviewEndpoint(IFormFile file)
    {
        var (imp, error) = await ReadZip(file);
        if (error is not null) return error;
        var name = NameFor(imp!, file.FileName, null);
        return TypedResults.Ok(new ImportPreview(name, await ToSnapshot(imp!, name, HashOnly), imp!.Ignored.ToArray()));
    }

    private static async Task<Results<Created<DesignSystemSummary>, ProblemHttpResult>> Import(IFormFile file, [FromForm] string? name, ICurrentUser me, AppDbContext db,
        IDesignSystemCatalog catalog, IAssetBlobs blobs, IDraftActivity activity, IEnumerable<ISnapshotContributor> contributors)
    {
        var (imp, error) = await ReadZip(file);
        if (error is not null) return error;
        var dsName = NameFor(imp!, file.FileName, name);
        if (await catalog.CannotCreateAsync(me.Id) is { } full) return Problems.BadRequest(full);
        var id = catalog.Create(dsName, "", me.Id);
        await ApplySnapshot(id, await ToSnapshot(imp!, dsName, b => blobs.AddAsync(id, b)), contributors);
        await activity.RecordAsync(id, "design-system.import", $"Imported \"{dsName}\" from zip");
        await db.SaveChangesAsync();
        return TypedResults.Created($"/api/design-systems/{id}", await catalog.GetSummaryAsync(id, AccessLevel.Owner));
    }

    /// <summary>Replaces this design system's whole draft with a zip's content, like restoring a release. Name and description stay.</summary>
    /// <param name="draftChangedAt">The draft's updatedAt when the person previewed the changes; if the draft has changed since, 409 so nobody's newer work is overwritten unseen.</param>
    private static async Task<Results<NoContent, ProblemHttpResult>> ImportIntoDraft(Guid id, IFormFile file, [FromForm] DateTime? draftChangedAt, AppDbContext db, IAssetBlobs blobs,
        IDesignSystemCatalog catalog, IDraftActivity activity, IEnumerable<ISnapshotContributor> contributors)
    {
        if (draftChangedAt is { } seen && (await catalog.GetSummaryAsync(id, AccessLevel.Editor)).UpdatedAt > seen.ToUniversalTime().AddMilliseconds(1))
            return Problems.Conflict("Draft changed", "Someone changed the draft after you previewed the import. Choose the zip again to see the current changes.");
        var (imp, error) = await ReadZip(file);
        if (error is not null) return error;
        await ApplySnapshot(id, await ToSnapshot(imp!, "", b => blobs.AddAsync(id, b)), contributors);
        await activity.RecordAsync(id, "draft.import", $"Replaced the draft from {Path.GetFileName(file.FileName)}");
        await db.SaveChangesAsync();
        return TypedResults.NoContent();
    }

    /// <summary>A new design system owned by the caller, from this one's draft (editors) or one of its releases (anyone who can see it).</summary>
    private static async Task<Results<Created<DesignSystemSummary>, ProblemHttpResult>> Copy(Guid id, CopyRequest req, HttpContext http, ICurrentUser me, AppDbContext db,
        IDesignSystemCatalog catalog, IAssetBlobs blobs, IDraftActivity activity, IEnumerable<ISnapshotContributor> contributors)
    {
        JsonNode snap;
        if (req.Release is { } n)
        {
            if (await Load(id, n, db) is not { } r) return Problems.NotFound("Release not found");
            snap = JsonNode.Parse(r.Snapshot)!;
        }
        else
        {
            if (http.AccessLevelOf() < AccessLevel.Editor) return Problems.Forbidden("Only editors can copy the draft. Copy a published version instead.");
            snap = await BuildSnapshot(id, catalog, contributors);
        }
        var name = (req.Name ?? "").Trim();
        if (name.Length == 0) name = $"Copy of {(string?)snap["name"]}"[..Math.Min(100, 8 + ((string?)snap["name"] ?? "").Length)];
        if (name.Length > 100) return Problems.Invalid(["Name must be at most 100 characters."]);
        if (await catalog.CannotCreateAsync(me.Id) is { } full) return Problems.BadRequest(full);
        var newId = catalog.Create(name, (string?)snap["description"] ?? "", me.Id);
        foreach (var sha in (snap["assets"] as JsonArray ?? []).Select(a => (string?)a?["sha256"]).OfType<string>().Distinct())
            if (await blobs.GetAsync(id, sha) is { } bytes) await blobs.AddAsync(newId, bytes);
        await ApplySnapshot(newId, snap, contributors);
        var from = req.Release is { } v ? $"version {v} of" : "the draft of";
        await activity.RecordAsync(newId, "design-system.copy", $"Copied from {from} \"{(string?)snap["name"]}\"");
        await db.SaveChangesAsync();
        return TypedResults.Created($"/api/design-systems/{newId}", await catalog.GetSummaryAsync(newId, AccessLevel.Owner));
    }

    private static async Task<Ok<JsonObject>> DraftSnapshot(Guid id, IDesignSystemCatalog catalog, IEnumerable<ISnapshotContributor> contributors) =>
        TypedResults.Ok(await BuildSnapshot(id, catalog, contributors));

    private static async Task<FileContentHttpResult> DraftExport(Guid id, IDesignSystemCatalog catalog, IEnumerable<ISnapshotContributor> contributors, IAssetBlobs blobs)
    {
        var snap = await BuildSnapshot(id, catalog, contributors);
        return TypedResults.File(await ZipExporter.WriteAsync(snap, sha => blobs.GetAsync(id, sha)), "application/zip", FileName(snap, "-draft"));
    }

    private static async Task<Ok<ReleaseSummary[]>> List(Guid id, AppDbContext db, IUserDirectory users)
    {
        var rows = await db.Set<ReleaseVersion>().AsNoTracking().Where(r => r.DesignSystemId == id).OrderByDescending(r => r.Number)
            .Select(r => new { r.Number, r.Notes, r.PublishedById, r.PublishedAt }).ToListAsync(); // never selects Snapshot
        var names = await users.GetUsersAsync(rows.Select(r => r.PublishedById));
        return TypedResults.Ok(rows.Select(r => new ReleaseSummary(r.Number, r.Notes, r.PublishedById, names.GetValueOrDefault(r.PublishedById)?.DisplayName ?? "Unknown", r.PublishedAt)).ToArray());
    }

    private static async Task<Results<Created<ReleaseSummary>, ProblemHttpResult>> Publish(Guid id, PublishRequest req, ICurrentUser me, AppDbContext db,
        IDesignSystemCatalog catalog, IEnumerable<ISnapshotContributor> contributors, IDraftActivity activity)
    {
        var notes = (req.Notes ?? "").Trim();
        if (notes.Length is < 1 or > 5000) return Problems.BadRequest("Notes must be 1-5000 characters.");
        // One consistent read: contributors query separately, and a release can never be fixed later if it mixes two draft states.
        string snapshot;
        await using (var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead))
        {
            var built = await BuildSnapshot(id, catalog, contributors);
            snapshot = built.ToJsonString();
            await tx.CommitAsync();
            // Nothing to release if the draft equals the latest version (parsed compare: the json column reorders keys).
            var latest = await db.Set<ReleaseVersion>().AsNoTracking().Where(r => r.DesignSystemId == id).OrderByDescending(r => r.Number)
                .Select(r => new { r.Number, r.Snapshot }).FirstOrDefaultAsync();
            if (latest is not null && JsonNode.DeepEquals(JsonNode.Parse(latest.Snapshot), built))
                return Problems.Conflict("No changes", $"The draft has no changes since v{latest.Number}.");
        }

        for (var attempt = 0; attempt < 2; attempt++)
        {
            var number = (await db.Set<ReleaseVersion>().Where(r => r.DesignSystemId == id).MaxAsync(r => (int?)r.Number) ?? 0) + 1;
            var release = new ReleaseVersion { Id = Guid.NewGuid(), DesignSystemId = id, Number = number, Notes = notes, PublishedById = me.Id, PublishedAt = DateTime.UtcNow, Snapshot = snapshot };
            db.Add(release);
            await activity.RecordAsync(id, "release.publish", $"Published version {number}", touchDraft: false);
            try
            {
                await db.SaveChangesAsync();
                return TypedResults.Created($"/api/design-systems/{id}/releases/{number}", new ReleaseSummary(number, notes, me.Id, me.DisplayName, release.PublishedAt));
            }
            catch (DbUpdateException ex) when (Problems.IsUniqueViolation(ex)) { db.ChangeTracker.Clear(); } // lost the race for this number: retry once
        }
        return Problems.Conflict("Publish conflict", "Another release was published at the same time. Try again.");
    }

    private static async Task<ReleaseVersion?> Load(Guid id, int number, AppDbContext db) =>
        await db.Set<ReleaseVersion>().AsNoTracking().SingleOrDefaultAsync(r => r.DesignSystemId == id && r.Number == number);

    private static async Task<Results<Ok<ReleaseDetail>, ProblemHttpResult>> Get(Guid id, int number, AppDbContext db, IUserDirectory users)
    {
        if (await Load(id, number, db) is not { } r) return Problems.NotFound("Release not found");
        var name = (await users.GetUsersAsync([r.PublishedById])).GetValueOrDefault(r.PublishedById)?.DisplayName ?? "Unknown";
        return TypedResults.Ok(new ReleaseDetail(new ReleaseSummary(r.Number, r.Notes, r.PublishedById, name, r.PublishedAt), JsonNode.Parse(r.Snapshot)!));
    }

    private static async Task<Results<FileContentHttpResult, ProblemHttpResult>> Asset(Guid id, int number, string sha256, HttpContext http, AppDbContext db, IAssetBlobs blobs)
    {
        if (await Load(id, number, db) is not { } r) return Problems.NotFound("Release not found");
        var entry = JsonNode.Parse(r.Snapshot)!["assets"]!.AsArray().FirstOrDefault(a => (string?)a?["sha256"] == sha256);
        if (entry is null || await blobs.GetAsync(id, sha256) is not { } bytes) return Problems.NotFound("Asset not found in this release");
        var type = (string)entry["contentType"]!;
        AssetRules.ApplyServingHeaders(http.Response, type, (string)entry["fileName"]!);
        return TypedResults.File(bytes, type);
    }

    private static async Task<Results<FileContentHttpResult, ProblemHttpResult>> Export(Guid id, int number, AppDbContext db, IAssetBlobs blobs)
    {
        if (await Load(id, number, db) is not { } r) return Problems.NotFound("Release not found");
        var snap = JsonNode.Parse(r.Snapshot)!;
        return TypedResults.File(await ZipExporter.WriteAsync(snap, sha => blobs.GetAsync(id, sha)), "application/zip", FileName(snap, $"-v{number}"));
    }

    private static async Task<Results<NoContent, ProblemHttpResult>> Restore(Guid id, int number, AppDbContext db, IEnumerable<ISnapshotContributor> contributors, IDraftActivity activity)
    {
        if (await Load(id, number, db) is not { } r) return Problems.NotFound("Release not found");
        await ApplySnapshot(id, JsonNode.Parse(r.Snapshot)!, contributors);
        await activity.RecordAsync(id, "release.restore", $"Restored draft from version {number}");
        await db.SaveChangesAsync();
        return TypedResults.NoContent();
    }
}
