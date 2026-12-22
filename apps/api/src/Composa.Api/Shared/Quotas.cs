namespace Composa.Api.Shared;

/// <summary>Per-user and per-design-system limits, so one account can't fill the server's disk or database.</summary>
public static class Quotas
{
    public const int OwnedDesignSystems = 50, ComponentsPerSystem = 300, DocsPerSystem = 300, AssetsPerSystem = 500;
    public const long AssetBytesPerSystem = 200L * 1024 * 1024;
}
