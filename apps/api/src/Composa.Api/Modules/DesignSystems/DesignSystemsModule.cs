using Microsoft.Extensions.DependencyInjection.Extensions;
using System.Text.Json.Nodes;
using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Modules.Releases.Contracts;
using Composa.Api.Shared;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.DesignSystems;

public sealed record CreateDesignSystemRequest(string Name, string? Description);
public sealed record UpdateDesignSystemRequest(string Name, string? Description, int Version);
public sealed record SetVisibilityRequest(Visibility Visibility);
public sealed record SetMemberRequest(MemberRole Role);
public sealed record TransferOwnershipRequest(Guid UserId);
public sealed record SaveOrderRequest(Guid[]? Ids);
public sealed record SetArchivedRequest(bool Archived);
/// <summary>Email is null for readers of an open design system: they see who is in, not how to reach them.</summary>
public sealed record MemberDto(Guid UserId, string? Email, string DisplayName, MemberRole Role, long? AvatarVersion);
public sealed record PresenceRequest(string? Section);
public sealed record PresenceDto(Guid UserId, string DisplayName, long? AvatarVersion, string? Section);
public sealed record ActivityDto(DateTime At, string UserName, string Action, string Summary);

public static class DesignSystemsModule
{
    public static IServiceCollection AddDesignSystemsModule(this IServiceCollection s)
    {
        s.AddScoped<IDesignSystemAccess, DesignSystemAccess>();
        s.AddScoped<IDraftActivity, DraftActivity>();
        s.AddScoped<IDesignSystemCatalog, DesignSystemCatalog>();
        s.AddScoped<IUserMemberships, UserMemberships>();
        s.TryAddSingleton(TimeProvider.System);
        s.AddSingleton<PresenceStore>();
        return s;
    }

    public static void MapDesignSystemsEndpoints(this RouteGroupBuilder api)
    {
        var g = api.MapGroup("/design-systems").WithTags("Design systems");
        g.MapGet("", List);
        g.MapPut("/order", SaveOrder).ProducesProblem(400);
        g.MapPost("", Create).ProducesProblem(400);
        var one = "/{id:guid}";
        g.MapGet(one, Get).RequireAccess(AccessLevel.Reader);
        g.MapPatch(one, Update).RequireAccess(AccessLevel.Editor).ProducesProblem(400).ProducesProblem(409);
        g.MapPut(one + "/visibility", SetVisibility).RequireAccess(AccessLevel.Owner).AllowWhenArchived(); // archiving freezes content, not who can see it
        g.MapDelete(one, Delete).RequireAccess(AccessLevel.Owner).AllowWhenArchived();
        g.MapPut(one + "/archived", SetArchived).RequireAccess(AccessLevel.Owner).AllowWhenArchived();
        g.MapGet(one + "/members", Members).RequireAccess(AccessLevel.Reader); // like a public repo's contributors, anyone who can read it sees who is in
        g.MapPut(one + "/members/{userId:guid}", SetMember).RequireAccess(AccessLevel.Owner).AllowWhenArchived().ProducesProblem(400);
        g.MapDelete(one + "/members/{userId:guid}", RemoveMember).RequireAccess(AccessLevel.Owner).AllowWhenArchived();
        g.MapPut(one + "/owner", TransferOwnership).RequireAccess(AccessLevel.Owner).AllowWhenArchived().ProducesProblem(400).ProducesProblem(403).ProducesProblem(404);
        g.MapGet(one + "/activity", Activity).RequireAccess(AccessLevel.Editor);
        g.MapPost(one + "/presence", Heartbeat).RequireAccess(AccessLevel.Reader).ProducesProblem(400);
        g.MapDelete(one + "/presence", Leave).RequireAccess(AccessLevel.Reader);
    }

    private static List<string> ValidateName(string? name, string? description)
    {
        var e = new List<string>();
        if (string.IsNullOrWhiteSpace(name) || name.Trim().Length > 100) e.Add("Name must be 1-100 characters.");
        if ((description ?? "").Length > 500) e.Add("Description must be at most 500 characters.");
        return e;
    }

    // shortcut: loads every design system the user could see, filtered in memory; fine for hundreds, page/filter in SQL beyond that
    private static async Task<Ok<DesignSystemSummary[]>> List(string? scope, ICurrentUser me, AppDbContext db, IReleaseInfo releases, IUserDirectory users)
    {
        var uid = me.Id;
        var rows = await db.Set<DesignSystem>().AsNoTracking()
            .Where(d => d.OwnerId == uid || d.Visibility == Visibility.AllUsers || db.Set<DesignSystemMember>().Any(m => m.DesignSystemId == d.Id && m.UserId == uid))
            .Select(d => new { Ds = d, Role = db.Set<DesignSystemMember>().Where(m => m.DesignSystemId == d.Id && m.UserId == uid).Select(m => (MemberRole?)m.Role).FirstOrDefault() })
            .ToListAsync();
        var latest = await releases.GetLatestAsync(rows.Select(r => r.Ds.Id).ToList());
        var owners = await users.GetUsersAsync(rows.Select(r => r.Ds.OwnerId));
        // mine: you own or edit it; shared: you were added as a viewer; public: open to all signed-in users and you're not in it;
        // archived: archived ones you own, edit or view (never in the other lists, and not shown to the public).
        var wanted = scope switch { "shared" => "shared", "public" => "public", "archived" => "archived", _ => "mine" };
        var result = new List<DesignSystemSummary>();
        foreach (var r in rows)
        {
            var level = r.Ds.OwnerId == uid ? AccessLevel.Owner
                : r.Role == MemberRole.Editor ? AccessLevel.Editor
                : r.Role == MemberRole.Viewer ? AccessLevel.Viewer
                : r.Ds.Visibility == Visibility.AllUsers && latest.ContainsKey(r.Ds.Id) ? AccessLevel.Reader : AccessLevel.None;
            if (level == AccessLevel.None) continue;
            var list = r.Ds.ArchivedAt != null ? (level == AccessLevel.Reader ? null : "archived")
                : level is AccessLevel.Owner or AccessLevel.Editor ? "mine" : level == AccessLevel.Viewer ? "shared" : "public";
            if (list != wanted) continue;
            result.Add(DesignSystemCatalog.ToSummary(r.Ds, level, latest.GetValueOrDefault(r.Ds.Id), owners));
        }
        // The caller's custom order; design systems they haven't placed yet (new or newly shared) come first, newest first.
        var order = await db.Set<DesignSystemOrder>().AsNoTracking().Where(o => o.UserId == uid).ToDictionaryAsync(o => o.DesignSystemId, o => o.Position);
        return TypedResults.Ok(result.OrderBy(s => order.ContainsKey(s.Id)).ThenBy(s => order.GetValueOrDefault(s.Id)).ThenByDescending(s => s.UpdatedAt).ToArray());
    }

    public const int MaxOrderIds = 500;

    /// <summary>Saves the caller's own drag order for one home-page list: ids in display order.</summary>
    private static async Task<Results<NoContent, ProblemHttpResult>> SaveOrder(SaveOrderRequest req, ICurrentUser me, AppDbContext db)
    {
        var ids = (req.Ids ?? []).ToList(); // a List, not an array: array.Contains binds to a span overload EF 9 can't translate on .NET 10
        if (ids.Count > MaxOrderIds) return Problems.BadRequest($"At most {MaxOrderIds} design systems can be ordered at once.");
        if (ids.Distinct().Count() != ids.Count) return Problems.BadRequest("Each design system may appear only once.");
        // Only ids that still exist: a row for anything else would fail the FK. Visibility doesn't matter, the row is private to the caller.
        var known = (await db.Set<DesignSystem>().Where(d => ids.Contains(d.Id)).Select(d => d.Id).ToListAsync()).ToHashSet();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.Set<DesignSystemOrder>().Where(o => o.UserId == me.Id && ids.Contains(o.DesignSystemId)).ExecuteDeleteAsync();
        db.AddRange(ids.Select((id, i) => (id, i)).Where(x => known.Contains(x.id)).Select(x => new DesignSystemOrder { UserId = me.Id, DesignSystemId = x.id, Position = x.i }));
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return TypedResults.NoContent();
    }

    private static async Task<Results<Created<DesignSystemSummary>, ProblemHttpResult>> Create(CreateDesignSystemRequest req, ICurrentUser me, AppDbContext db,
        IDesignSystemCatalog catalog, IDraftActivity activity, IEnumerable<ISnapshotContributor> contributors)
    {
        var errors = ValidateName(req.Name, req.Description);
        if (errors.Count > 0) return Problems.Invalid(errors);
        var name = req.Name.Trim();
        if (await catalog.CannotCreateAsync(me.Id) is { } full) return Problems.BadRequest(full);
        var id = catalog.Create(name, (req.Description ?? "").Trim(), me.Id);
        foreach (var c in contributors) await c.RestoreAsync(id, EmptySnapshotPart(c.Key, name));
        await activity.RecordAsync(id, "design-system.create", $"Created \"{name}\"");
        await db.SaveChangesAsync();
        return TypedResults.Created($"/api/design-systems/{id}", await catalog.GetSummaryAsync(id, AccessLevel.Owner));
    }

    private static JsonNode EmptySnapshotPart(string key, string name) => key switch
    {
        "tokens" => new JsonObject
        {
            ["name"] = name, ["version"] = 1,
            ["color"] = new JsonObject { ["themes"] = new JsonArray(new JsonObject { ["id"] = "light", ["name"] = "Light" }), ["tokens"] = new JsonArray() },
            ["type"] = new JsonObject { ["fonts"] = new JsonArray(), ["families"] = new JsonObject(), ["groups"] = new JsonArray() },
            ["spacing"] = new JsonObject { ["tokens"] = new JsonArray() },
            ["radius"] = new JsonObject { ["tokens"] = new JsonArray() },
            ["shadow"] = new JsonObject { ["tokens"] = new JsonArray() },
        },
        "styles" => JsonValue.Create("")!,
        _ => new JsonArray(),
    };

    private static async Task<Ok<DesignSystemSummary>> Get(Guid id, HttpContext http, AppDbContext db, IDesignSystemCatalog catalog) =>
        TypedResults.Ok(await catalog.GetSummaryAsync(id, http.AccessLevelOf()));

    private static async Task<Results<Ok<DesignSystemSummary>, ProblemHttpResult>> Update(Guid id, UpdateDesignSystemRequest req, HttpContext http, AppDbContext db, IDesignSystemCatalog catalog)
    {
        var errors = ValidateName(req.Name, req.Description);
        if (errors.Count > 0) return Problems.Invalid(errors);
        var name = req.Name.Trim(); var desc = (req.Description ?? "").Trim();
        var rows = await db.Set<DesignSystem>().Where(d => d.Id == id && d.Version == req.Version)
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.Name, name).SetProperty(d => d.Description, desc).SetProperty(d => d.Version, d => d.Version + 1));
        if (rows == 0) return Problems.EditConflict();
        return TypedResults.Ok(await catalog.GetSummaryAsync(id, http.AccessLevelOf()));
    }

    private static async Task<Ok<DesignSystemSummary>> SetVisibility(Guid id, SetVisibilityRequest req, HttpContext http, AppDbContext db, IDesignSystemCatalog catalog)
    {
        await db.Set<DesignSystem>().Where(d => d.Id == id).ExecuteUpdateAsync(s => s.SetProperty(d => d.Visibility, req.Visibility));
        return TypedResults.Ok(await catalog.GetSummaryAsync(id, http.AccessLevelOf()));
    }

    private static async Task<Ok<DesignSystemSummary>> SetArchived(Guid id, SetArchivedRequest req, HttpContext http, AppDbContext db, IDesignSystemCatalog catalog, IDraftActivity activity)
    {
        // Only a real change is recorded; archiving twice keeps the first date.
        var target = db.Set<DesignSystem>().Where(d => d.Id == id);
        var rows = req.Archived
            ? await target.Where(d => d.ArchivedAt == null).ExecuteUpdateAsync(s => s.SetProperty(d => d.ArchivedAt, DateTime.UtcNow))
            : await target.Where(d => d.ArchivedAt != null).ExecuteUpdateAsync(s => s.SetProperty(d => d.ArchivedAt, (DateTime?)null));
        if (rows > 0)
        {
            await activity.RecordAsync(id, req.Archived ? "design-system.archive" : "design-system.restore",
                req.Archived ? "Archived the design system" : "Restored the design system from the archive", touchDraft: false);
            await db.SaveChangesAsync();
        }
        return TypedResults.Ok(await catalog.GetSummaryAsync(id, http.AccessLevelOf()));
    }

    private static async Task<NoContent> Delete(Guid id, AppDbContext db)
    {
        await db.Set<DesignSystem>().Where(d => d.Id == id).ExecuteDeleteAsync(); // FKs cascade to every module's tables
        return TypedResults.NoContent();
    }

    private static async Task<Ok<MemberDto[]>> Members(Guid id, HttpContext http, AppDbContext db, IUserDirectory users)
    {
        var showEmail = http.AccessLevelOf() >= AccessLevel.Viewer;
        var members = await db.Set<DesignSystemMember>().AsNoTracking().Where(m => m.DesignSystemId == id).ToListAsync();
        var info = await users.GetUsersAsync(members.Select(m => m.UserId));
        return TypedResults.Ok(members.Where(m => info.ContainsKey(m.UserId))
            .Select(m => new MemberDto(m.UserId, showEmail ? info[m.UserId].Email : null, info[m.UserId].DisplayName, m.Role, info[m.UserId].AvatarVersion)).OrderBy(m => m.DisplayName).ToArray());
    }

    private static async Task<Results<Ok<MemberDto>, ProblemHttpResult>> SetMember(Guid id, Guid userId, SetMemberRequest req, AppDbContext db, IUserDirectory users)
    {
        if (!Enum.IsDefined(req.Role)) return Problems.BadRequest("Role must be editor or viewer.");
        var ds = await db.Set<DesignSystem>().AsNoTracking().SingleAsync(d => d.Id == id);
        if (ds.OwnerId == userId) return Problems.BadRequest("The owner cannot be added as a member.");
        if ((await users.GetUsersAsync([userId])).GetValueOrDefault(userId) is not { } user) return Problems.NotFound("User not found");
        var m = await db.Set<DesignSystemMember>().SingleOrDefaultAsync(x => x.DesignSystemId == id && x.UserId == userId);
        if (m is null) db.Add(new DesignSystemMember { DesignSystemId = id, UserId = userId, Role = req.Role });
        else if (m.Role != req.Role) { m.Role = req.Role; await ForgetPlace(db, id, userId); } // editor↔viewer moves it between their two home lists
        await db.SaveChangesAsync();
        return TypedResults.Ok(new MemberDto(userId, user.Email, user.DisplayName, req.Role, user.AvatarVersion));
    }

    private static async Task<NoContent> RemoveMember(Guid id, Guid userId, AppDbContext db)
    {
        await db.Set<DesignSystemMember>().Where(m => m.DesignSystemId == id && m.UserId == userId).ExecuteDeleteAsync();
        await ForgetPlace(db, id, userId);
        return TypedResults.NoContent();
    }

    /// <summary>Drops a person's saved position for a design system, so it shows up as new wherever it lands next.</summary>
    private static Task ForgetPlace(AppDbContext db, Guid id, Guid userId) =>
        db.Set<DesignSystemOrder>().Where(o => o.DesignSystemId == id && o.UserId == userId).ExecuteDeleteAsync();

    /// <summary>Hands the design system to another user. The previous owner stays on as an editor; the new owner's member row goes away.</summary>
    private static async Task<Results<Ok<DesignSystemSummary>, ProblemHttpResult>> TransferOwnership(Guid id, TransferOwnershipRequest req, ICurrentUser me,
        AppDbContext db, IUserDirectory users, IDraftActivity activity, IDesignSystemCatalog catalog)
    {
        if ((await users.GetUsersAsync([req.UserId])).GetValueOrDefault(req.UserId) is not { } user) return Problems.NotFound("User not found");
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            // Lock the row so two concurrent transfers can't both pass the owner check.
            var ds = await db.Set<DesignSystem>().FromSql($"SELECT * FROM DesignSystems WHERE Id = {id} FOR UPDATE").SingleAsync();
            if (ds.OwnerId != me.Id) return Problems.Forbidden("Only the owner can transfer ownership.");
            if (req.UserId == ds.OwnerId) return Problems.BadRequest("That person already owns this design system.");
            if (!await users.LockAsync(req.UserId)) return Problems.NotFound("User not found"); // pairs with account deletion
            // Anyone can register with any address, so only hand a design system to someone whose email is proven.
            if (!user.EmailVerified && await users.VerifiesEmailsAsync()) return Problems.BadRequest($"{user.DisplayName}'s email isn't verified yet. They can verify it by signing in with a Google account that uses that address.");
            if (await catalog.CannotCreateAsync(req.UserId) is not null) return Problems.BadRequest($"{user.DisplayName} already owns the most design systems allowed ({Quotas.OwnedDesignSystems}).");
            var previous = ds.OwnerId;
            await db.Set<DesignSystemMember>().Where(m => m.DesignSystemId == id && (m.UserId == req.UserId || m.UserId == previous)).ExecuteDeleteAsync();
            ds.OwnerId = req.UserId;
            db.Add(new DesignSystemMember { DesignSystemId = id, UserId = previous, Role = MemberRole.Editor });
            await activity.RecordAsync(id, "ownership.transfer", $"Transferred ownership to {user.DisplayName}", touchDraft: false);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
        }
        return TypedResults.Ok(await catalog.GetSummaryAsync(id, AccessLevel.Editor));
    }

    /// <summary>"I'm here" ping, sent every ~15 s by an open page. Returns everyone else who is here now.</summary>
    private static async Task<Results<Ok<PresenceDto[]>, ProblemHttpResult>> Heartbeat(Guid id, PresenceRequest req, ICurrentUser me, PresenceStore store, IUserDirectory users)
    {
        var section = req.Section is { Length: > 0 } s ? s : null;
        if (section is { Length: > 40 } || (section is not null && !section.All(c => c is >= 'a' and <= 'z' or '-' or (>= '0' and <= '9'))))
            return Problems.BadRequest("Section must be a short lowercase name such as \"tokens\".");
        var self = (await users.GetUsersAsync([me.Id])).GetValueOrDefault(me.Id);
        if (self?.ShowPresence == true) store.Touch(id, me.Id, section);
        else store.Leave(id, me.Id); // hidden users are never listed
        var here = store.Here(id).Where(p => p.UserId != me.Id).ToList();
        var info = await users.GetUsersAsync(here.Select(p => p.UserId));
        return TypedResults.Ok(here.Where(p => info.GetValueOrDefault(p.UserId)?.ShowPresence == true)
            .Select(p => new PresenceDto(p.UserId, info[p.UserId].DisplayName, info[p.UserId].AvatarVersion, p.Section))
            .OrderBy(p => p.DisplayName).ToArray());
    }

    private static NoContent Leave(Guid id, ICurrentUser me, PresenceStore store)
    {
        store.Leave(id, me.Id);
        return TypedResults.NoContent();
    }

    private static async Task<Ok<ActivityDto[]>> Activity(Guid id, AppDbContext db, IUserDirectory users)
    {
        var rows = await db.Set<AuditLog>().AsNoTracking().Where(a => a.DesignSystemId == id).OrderByDescending(a => a.At).Take(50).ToListAsync();
        var names = await users.GetUsersAsync(rows.Select(r => r.UserId));
        return TypedResults.Ok(rows.Select(r => new ActivityDto(r.At, names.GetValueOrDefault(r.UserId)?.DisplayName ?? "Unknown", r.Action, r.Summary)).ToArray());
    }
}
