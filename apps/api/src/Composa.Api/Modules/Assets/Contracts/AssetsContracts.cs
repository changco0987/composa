using System.Net.Http.Headers;

namespace Composa.Api.Modules.Assets.Contracts;

public interface IAssetBlobs
{
    /// <summary>Stores the bytes for this design system if not already there (insert is tracked, not saved). Returns the lowercase hex SHA-256.</summary>
    Task<string> AddAsync(Guid designSystemId, byte[] bytes);
    Task<byte[]?> GetAsync(Guid designSystemId, string sha256);
}

public static class AssetRules
{
    public const int MaxBytes = 2 * 1024 * 1024;

    private static readonly Dictionary<string, string> ByExtension = new(StringComparer.OrdinalIgnoreCase)
    {
        [".svg"] = "image/svg+xml", [".png"] = "image/png", [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg",
        [".webp"] = "image/webp", [".gif"] = "image/gif", [".woff2"] = "font/woff2",
    };

    public static string? ContentTypeFor(string fileName) => ByExtension.GetValueOrDefault(Path.GetExtension(fileName));

    /// <summary>A group or file name that is safe in paths and response headers: no slashes, quotes, ".." or control characters.</summary>
    public static bool IsSafeName(string name, int max) =>
        name.Length >= 1 && name.Length <= max && !name.Contains("..") && !name.Any(c => char.IsControl(c) || c is '/' or '\\' or '"');

    /// <summary>Sets the contract's safe-serving headers on an asset response.</summary>
    public static void ApplyServingHeaders(HttpResponse response, string contentType, string fileName)
    {
        response.Headers["X-Content-Type-Options"] = "nosniff";
        response.Headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
        response.Headers["Content-Disposition"] = new ContentDispositionHeaderValue(contentType.StartsWith("image/") ? "inline" : "attachment") { FileName = fileName }.ToString();
    }
}
