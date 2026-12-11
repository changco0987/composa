namespace Composa.Api.Modules.Releases.Contracts;

public sealed record LatestRelease(int Number, DateTime PublishedAt);

public interface IReleaseInfo
{
    Task<bool> HasReleaseAsync(Guid designSystemId, CancellationToken ct = default);
    Task<Dictionary<Guid, LatestRelease>> GetLatestAsync(IReadOnlyCollection<Guid> designSystemIds, CancellationToken ct = default);
}
