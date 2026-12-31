using System.Text.Json.Nodes;

namespace Composa.Api.Modules.DesignSystems.Contracts;

/// <summary>None &lt; Reader &lt; Viewer &lt; Editor &lt; Owner.</summary>
public enum AccessLevel { None = 0, Reader, Viewer, Editor, Owner }

public interface IDesignSystemAccess
{
    Task<AccessLevel> GetLevelAsync(Guid designSystemId, Guid userId, CancellationToken ct = default);
    /// <summary>Archived design systems are read-only for everyone until the owner restores them.</summary>
    Task<bool> IsArchivedAsync(Guid designSystemId, CancellationToken ct = default);
}

public interface IDraftActivity
{
    /// <summary>Adds an audit row and (unless <paramref name="touchDraft"/> is false) bumps DraftChangedAt. Does not save: the caller's SaveChanges commits it with the change.</summary>
    Task RecordAsync(Guid designSystemId, string action, string summary, bool touchDraft = true);
}

/// <summary>One slice of a snapshot. Restore must not save; the caller saves once so the whole restore is one transaction.</summary>
public interface ISnapshotContributor
{
    string Key { get; }
    Task<JsonNode> CaptureAsync(Guid designSystemId);
    Task RestoreAsync(Guid designSystemId, JsonNode part);
}

/// <summary>Thrown by contributors when a snapshot part is invalid; mapped to 400.</summary>
public sealed class SnapshotValidationException(string message) : Exception(message);

public enum Visibility { Private, AllUsers }

public sealed record DesignSystemSummary(Guid Id, string Name, string Description, Guid OwnerId, string OwnerName, Visibility Visibility,
    AccessLevel MyRole, int? LatestRelease, DateTime? LatestReleaseAt, bool HasUnpublishedChanges, DateTime UpdatedAt, int Version, long? OwnerAvatarVersion = null, DateTime? ArchivedAt = null);

public sealed record DesignSystemInfo(Guid Id, string Name, string Description);

public interface IDesignSystemCatalog
{
    Task<DesignSystemInfo?> GetAsync(Guid id, CancellationToken ct = default);
    /// <summary>Null when the user may create (own) another design system, else the reason they can't.</summary>
    Task<string?> CannotCreateAsync(Guid ownerId, CancellationToken ct = default);
    /// <summary>Adds a new design system to the context (not saved) and returns its id.</summary>
    Task<DesignSystemSummary> GetSummaryAsync(Guid id, AccessLevel myRole, CancellationToken ct = default);
    Guid Create(string name, string description, Guid ownerId);
}

public sealed record UserDesignSystem(Guid Id, string Name, string Role, DateTime? ArchivedAt);
public sealed record UserDesignSystemActivity(DateTime At, Guid DesignSystemId, string DesignSystemName, string Action, string Summary);

/// <summary>A user's footprint in design systems, for account deletion and the backoffice.</summary>
public interface IUserMemberships
{
    Task<int> CountOwnedAsync(Guid userId, CancellationToken ct = default);
    Task<Dictionary<Guid, int>> CountOwnedByAsync(IReadOnlyCollection<Guid> userIds, CancellationToken ct = default);
    /// <summary>Every design system the user owns or is a member of; Role is owner, editor or viewer.</summary>
    Task<UserDesignSystem[]> ListAsync(Guid userId, CancellationToken ct = default);
    /// <summary>What the user changed in design systems, newest first, older than <paramref name="before"/> if given.</summary>
    /// <summary>The newest <paramref name="take"/> design-system changes by this user, newest first.</summary>
    Task<UserDesignSystemActivity[]> ActivityAsync(Guid userId, int take, CancellationToken ct = default);
    /// <summary>How many changes <see cref="ActivityAsync"/> can list for this user.</summary>
    Task<int> CountActivityAsync(Guid userId, CancellationToken ct = default);
    /// <summary>Admin handover of a design system from one user to another (who must exist). Null when done, else why not.</summary>
    Task<string?> HandOverAsync(Guid designSystemId, Guid fromUserId, Guid toUserId, CancellationToken ct = default);
    /// <summary>Removes the user from every design system they are a member of (not saved changes: runs immediately).</summary>
    Task RemoveUserAsync(Guid userId, CancellationToken ct = default);
}
