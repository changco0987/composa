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
            latest?.Number, latest?.PublishedAt, latest is null || d.DraftChangedAt > latest.PublishedAt, d.DraftChangedAt, d.Version);

    public async Task<DesignSystemSummary> GetSummaryAsync(Guid id, AccessLevel myRole, CancellationToken ct = default)
    {
        var d = await db.Set<DesignSystem>().AsNoTracking().SingleAsync(x => x.Id == id, ct);
        var latest = (await releases.GetLatestAsync([id], ct)).GetValueOrDefault(id);
        return ToSummary(d, myRole, latest, await users.GetUsersAsync([d.OwnerId], ct));
    }

    public Task<DesignSystemInfo?> GetAsync(Guid id, CancellationToken ct = default) =>
        db.Set<DesignSystem>().AsNoTracking().Where(d => d.Id == id).Select(d => new DesignSystemInfo(d.Id, d.Name, d.Description)).SingleOrDefaultAsync(ct);

    public Guid Create(string name, string description, Guid ownerId)
    {
        var now = DateTime.UtcNow;
        var ds = new DesignSystem { Id = Guid.NewGuid(), Name = name, Description = description, OwnerId = ownerId, CreatedAt = now, DraftChangedAt = now };
        db.Add(ds);
        return ds.Id;
    }
}
