using Composa.Api.Modules.DesignSystems.Contracts;
using Composa.Api.Modules.Identity.Contracts;
using Composa.Api.Modules.Releases.Contracts;
using Composa.Api.Shared;
using Microsoft.EntityFrameworkCore;

namespace Composa.Api.Modules.DesignSystems;

internal sealed class DesignSystemAccess(AppDbContext db, IReleaseInfo releases) : IDesignSystemAccess
{
    public async Task<AccessLevel> GetLevelAsync(Guid dsId, Guid userId, CancellationToken ct = default)
    {
        var ds = await db.Set<DesignSystem>().AsNoTracking().Where(d => d.Id == dsId)
            .Select(d => new { d.OwnerId, d.Visibility }).SingleOrDefaultAsync(ct);
        if (ds is null) return AccessLevel.None;
        if (ds.OwnerId == userId) return AccessLevel.Owner;
        var role = await db.Set<DesignSystemMember>().AsNoTracking()
            .Where(m => m.DesignSystemId == dsId && m.UserId == userId).Select(m => (MemberRole?)m.Role).SingleOrDefaultAsync(ct);
        if (role == MemberRole.Editor) return AccessLevel.Editor;
        if (role == MemberRole.Viewer) return AccessLevel.Viewer;
        return ds.Visibility == Visibility.AllUsers && await releases.HasReleaseAsync(dsId, ct) ? AccessLevel.Reader : AccessLevel.None;
    }

    public Task<bool> IsArchivedAsync(Guid dsId, CancellationToken ct = default) =>
        db.Set<DesignSystem>().AnyAsync(d => d.Id == dsId && d.ArchivedAt != null, ct);
}

internal sealed class DraftActivity(AppDbContext db, ICurrentUser me) : IDraftActivity
{
    public async Task RecordAsync(Guid dsId, string action, string summary, bool touchDraft = true)
    {
        var now = DateTime.UtcNow;
        db.Add(new AuditLog { Id = Guid.NewGuid(), DesignSystemId = dsId, UserId = me.Id, At = now, Action = action, Summary = summary.Length > 500 ? summary[..500] : summary });
        if (touchDraft && await db.Set<DesignSystem>().FindAsync(dsId) is { } ds) ds.DraftChangedAt = now;
    }
}

internal sealed class DesignSystemCatalog(AppDbContext db, IReleaseInfo releases, IUserDirectory users) : IDesignSystemCatalog
{
    public static DesignSystemSummary ToSummary(DesignSystem d, AccessLevel level, LatestRelease? latest, Dictionary<Guid, UserInfo> owners) =>
        new(d.Id, d.Name, d.Description, d.OwnerId, owners.GetValueOrDefault(d.OwnerId)?.DisplayName ?? "", d.Visibility, level,
            latest?.Number, latest?.PublishedAt, latest is null || d.DraftChangedAt > latest.PublishedAt, d.DraftChangedAt, d.Version,
            owners.GetValueOrDefault(d.OwnerId)?.AvatarVersion, d.ArchivedAt);

    public async Task<DesignSystemSummary> GetSummaryAsync(Guid id, AccessLevel myRole, CancellationToken ct = default)
    {
        var d = await db.Set<DesignSystem>().AsNoTracking().SingleAsync(x => x.Id == id, ct);
        var latest = (await releases.GetLatestAsync([id], ct)).GetValueOrDefault(id);
        return ToSummary(d, myRole, latest, await users.GetUsersAsync([d.OwnerId], ct));
    }

    public Task<DesignSystemInfo?> GetAsync(Guid id, CancellationToken ct = default) =>
        db.Set<DesignSystem>().AsNoTracking().Where(d => d.Id == id).Select(d => new DesignSystemInfo(d.Id, d.Name, d.Description)).SingleOrDefaultAsync(ct);

    public async Task<string?> CannotCreateAsync(Guid ownerId, CancellationToken ct = default) =>
        await db.Set<DesignSystem>().CountAsync(d => d.OwnerId == ownerId, ct) >= Quotas.OwnedDesignSystems
            ? $"You can own at most {Quotas.OwnedDesignSystems} design systems. Delete or hand over one first." : null;

    public Guid Create(string name, string description, Guid ownerId)
    {
        var now = DateTime.UtcNow;
        var ds = new DesignSystem { Id = Guid.NewGuid(), Name = name, Description = description, OwnerId = ownerId, CreatedAt = now, DraftChangedAt = now };
        db.Add(ds);
        return ds.Id;
    }
}

internal sealed class UserMemberships(AppDbContext db, IUserDirectory users, IDraftActivity activity) : IUserMemberships
{
    public Task<int> CountOwnedAsync(Guid userId, CancellationToken ct = default) =>
        db.Set<DesignSystem>().CountAsync(d => d.OwnerId == userId, ct);

    public async Task<Dictionary<Guid, int>> CountOwnedByAsync(IReadOnlyCollection<Guid> userIds, CancellationToken ct = default) =>
        await db.Set<DesignSystem>().Where(d => userIds.Contains(d.OwnerId)).GroupBy(d => d.OwnerId)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);

    public async Task<UserDesignSystem[]> ListAsync(Guid userId, CancellationToken ct = default)
    {
        var owned = await db.Set<DesignSystem>().AsNoTracking().Where(d => d.OwnerId == userId)
            .Select(d => new UserDesignSystem(d.Id, d.Name, "owner", d.ArchivedAt)).ToListAsync(ct);
        var member = await db.Set<DesignSystemMember>().AsNoTracking().Where(m => m.UserId == userId)
            .Join(db.Set<DesignSystem>(), m => m.DesignSystemId, d => d.Id, (m, d) => new { d.Id, d.Name, m.Role, d.ArchivedAt }).ToListAsync(ct);
        return [.. owned.Concat(member.Select(m => new UserDesignSystem(m.Id, m.Name, m.Role == MemberRole.Editor ? "editor" : "viewer", m.ArchivedAt))).OrderBy(d => d.Name)];
    }

    private IQueryable<AuditLog> ActivityOf(Guid userId) =>
        db.Set<AuditLog>().AsNoTracking().Where(a => a.UserId == userId && db.Set<DesignSystem>().Any(d => d.Id == a.DesignSystemId));

    public async Task<UserDesignSystemActivity[]> ActivityAsync(Guid userId, int take, CancellationToken ct = default) =>
        await ActivityOf(userId).OrderByDescending(a => a.At).ThenBy(a => a.Id).Take(take)
            .Join(db.Set<DesignSystem>(), a => a.DesignSystemId, d => d.Id, (a, d) => new UserDesignSystemActivity(a.At, d.Id, d.Name, a.Action, a.Summary))
            .ToArrayAsync(ct);

    public Task<int> CountActivityAsync(Guid userId, CancellationToken ct = default) => ActivityOf(userId).CountAsync(ct);

    public async Task<string?> HandOverAsync(Guid designSystemId, Guid fromUserId, Guid toUserId, CancellationToken ct = default)
    {
        if (fromUserId == toUserId) return "Choose someone else.";
        if ((await users.GetUsersAsync([toUserId], ct)).GetValueOrDefault(toUserId) is not { } to) return "That person wasn't found.";
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Same locking as the owner's own transfer: the row, then the new owner (so their account can't be deleted meanwhile).
        var ds = await db.Set<DesignSystem>().FromSql($"SELECT * FROM DesignSystems WHERE Id = {designSystemId} FOR UPDATE").SingleOrDefaultAsync(ct);
        if (ds is null || ds.OwnerId != fromUserId) return "That design system isn't owned by this user.";
        if (!await users.LockAsync(toUserId, ct)) return "That person wasn't found.";
        await db.Set<DesignSystemMember>().Where(m => m.DesignSystemId == designSystemId && (m.UserId == toUserId || m.UserId == fromUserId)).ExecuteDeleteAsync(ct);
        ds.OwnerId = toUserId;
        db.Add(new DesignSystemMember { DesignSystemId = designSystemId, UserId = fromUserId, Role = MemberRole.Editor });
        await activity.RecordAsync(designSystemId, "ownership.transfer", $"An admin transferred ownership to {to.DisplayName}", touchDraft: false);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return null;
    }

    public async Task RemoveUserAsync(Guid userId, CancellationToken ct = default)
    {
        await db.Set<DesignSystemMember>().Where(m => m.UserId == userId).ExecuteDeleteAsync(ct);
        await db.Set<DesignSystemOrder>().Where(o => o.UserId == userId).ExecuteDeleteAsync(ct);
    }
}

/// <summary>Who has a design system open right now. Entries expire when their page stops pinging.</summary>
// shortcut: in-process memory; with several API instances each one only sees its own viewers. Move to Redis or a table then.
internal sealed class PresenceStore(TimeProvider clock)
{
    public static readonly TimeSpan Ttl = TimeSpan.FromSeconds(45);
    private readonly System.Collections.Concurrent.ConcurrentDictionary<(Guid Ds, Guid User), (string? Section, DateTimeOffset Seen)> entries = new();

    public void Touch(Guid ds, Guid user, string? section)
    {
        var now = clock.GetUtcNow();
        entries[(ds, user)] = (section, now);
        foreach (var (k, v) in entries) if (now - v.Seen > Ttl) entries.TryRemove(k, out _); // tiny map: prune on every write
    }

    public void Leave(Guid ds, Guid user) => entries.TryRemove((ds, user), out _);

    public IEnumerable<(Guid UserId, string? Section)> Here(Guid ds)
    {
        var now = clock.GetUtcNow();
        return entries.Where(e => e.Key.Ds == ds && now - e.Value.Seen <= Ttl).Select(e => (e.Key.User, e.Value.Section)).ToList();
    }
}
