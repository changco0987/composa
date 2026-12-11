using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Composa.Api.Modules.Releases;

/// <summary>Writes a snapshot in the zip format that <see cref="ZipImporter"/> reads.</summary>
public static class ZipExporter
{
    private static readonly JsonSerializerOptions Indented = new() { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public static async Task<byte[]> WriteAsync(JsonNode snapshot, Func<string, Task<byte[]?>> getBlob)
    {
        using var ms = new MemoryStream();
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
        {
            void Add(string path, byte[] bytes)
            {
                using var s = zip.CreateEntry(path, CompressionLevel.Optimal).Open();
                s.Write(bytes);
            }
            void AddText(string path, string text) => Add(path, new UTF8Encoding(false).GetBytes(text));

            AddText("tokens.json", snapshot["tokens"]!.ToJsonString(Indented));
            AddText("design-system.json", new JsonObject { ["title"] = (string?)snapshot["name"], ["description"] = (string?)snapshot["description"] }.ToJsonString(Indented));
            AddText("components/bundle.css", (string?)snapshot["styles"] ?? "");

            foreach (var c in snapshot["components"]!.AsArray())
            {
                var name = (string)c!["name"]!;
                var header = $"<!-- @dsCard group=\"{Q((string)c["group"]!)}\" height={(int)c["height"]!}" +
                    ((string?)c["subtitle"] is { Length: > 0 } sub ? $" subtitle=\"{Q(sub)}\"" : "") + " -->\n";
                AddText($"components/{name}/preview.html", header + (string)c["previewHtml"]!);
                if (((string)c["readme"]!).Length > 0) AddText($"components/{name}/README.md", (string)c["readme"]!);
            }
            foreach (var d in snapshot["docs"]!.AsArray())
            {
                var slug = (string)d!["slug"]!;
                AddText(slug == "readme" ? "README.md" : $"{slug}.md", (string)d["markdown"]!);
            }
            foreach (var a in snapshot["assets"]!.AsArray())
            {
                var bytes = await getBlob((string)a!["sha256"]!) ?? throw new InvalidOperationException("Missing asset content " + a["sha256"]);
                Add($"assets/{(string)a["group"]!}/{(string)a["fileName"]!}", bytes);
            }
        }
        return ms.ToArray();
    }

    // The header format has no escapes: quotes would end the value and "--" (as in "-->") would end the comment.
    private static string Q(string s) => System.Text.RegularExpressions.Regex.Replace(s.Replace('"', '\''), "-{2,}", "-");
}
