using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Composa.Api.Modules.Assets.Contracts;
using Composa.Api.Shared;

namespace Composa.Api.Modules.Releases;

public sealed class ImportException(string message) : Exception(message);

public sealed record ImportedComponent(string Name, string Group, string? Subtitle, int Height, string Readme, string PreviewHtml);
public sealed record ImportedDoc(string Slug, string Title, string Markdown, int Order);
public sealed record ImportedAsset(string Group, string FileName, string ContentType, byte[] Bytes);

public sealed class ImportedSystem
{
    public string? Title { get; set; }
    public JsonNode? Tokens { get; set; }
    public string Styles { get; set; } = "";
    public List<ImportedComponent> Components { get; } = [];
    public List<ImportedDoc> Docs { get; } = [];
    public List<ImportedAsset> Assets { get; } = [];
    /// <summary>Files in the zip that aren't part of the format, so the person can see what was left out.</summary>
    public List<string> Ignored { get; } = [];
}

/// <summary>Reads the zip format from the architecture contract. Pure: no DB, no HTTP.</summary>
public static partial class ZipImporter
{
    public const long MaxZipBytes = 20L * 1024 * 1024;
    public const int MaxEntries = 1000;
    public const long MaxUncompressedBytes = 30L * 1024 * 1024;
    // Per-file caps, checked before anything is parsed: a few KB of zip can expand into a document that costs GBs to parse.
    // Bytes, so a little above the character limits the modules enforce later (UTF-8 text is rarely more than 2 bytes a character).
    private const long MaxTokensBytes = 512 * 1024, MaxMetaBytes = 64 * 1024, MaxCssBytes = 1024 * 1024,
        MaxPreviewBytes = 512 * 1024, MaxReadmeBytes = 256 * 1024, MaxMarkdownBytes = 512 * 1024;

    [GeneratedRegex("^[A-Za-z0-9 _-]{1,100}$")] private static partial Regex ComponentNameRx();
    [GeneratedRegex(@"^\s*<!--\s*@dsCard\b(?<attrs>.*?)-->[ \t]*\r?\n?", RegexOptions.Singleline)] private static partial Regex CardHeaderRx();
    [GeneratedRegex("""(?<k>\w+)=(?:"(?<q>[^"]*)"|(?<u>\S+))""")] private static partial Regex AttrRx();
    [GeneratedRegex("[^a-z0-9]+")] private static partial Regex NonSlugRx();

    public static ImportedSystem Parse(Stream zip)
    {
        if (zip.CanSeek && zip.Length > MaxZipBytes) throw new ImportException("The zip is larger than 20 MB.");
        ZipArchive archive;
        try { archive = new ZipArchive(zip, ZipArchiveMode.Read, leaveOpen: true); }
        catch (Exception ex) when (ex is InvalidDataException or ArgumentOutOfRangeException or IOException) { throw new ImportException("The file is not a valid zip archive."); }

        using (archive)
        {
            if (archive.Entries.Count > MaxEntries) throw new ImportException($"The zip has more than {MaxEntries} entries.");
            long declared = 0;
            var files = new Dictionary<string, ZipArchiveEntry>();
            foreach (var e in archive.Entries)
            {
                var path = e.FullName;
                if (path.Length == 0) continue;
                if (path.Contains('\\') || path.StartsWith('/') || path.Contains(':') || path.Split('/').Contains(".."))
                    throw new ImportException($"Unsafe path in zip: {path}");
                declared += e.Length;
                if (path.EndsWith('/')) continue;
                if (path.StartsWith("project/", StringComparison.Ordinal)) path = path["project/".Length..];
                if (!files.TryAdd(path, e)) throw new ImportException($"Duplicate entry in zip: {path}");
            }
            if (declared > MaxUncompressedBytes) throw new ImportException("The zip expands to more than 30 MB.");

            long budget = MaxUncompressedBytes; // real bytes counted while reading, whatever the headers claim
            byte[] Read(ZipArchiveEntry e, long max)
            {
                var tooBig = $"{e.FullName} is larger than {max / 1024} KB.";
                if (e.Length > max) throw new ImportException(tooBig);
                using var s = e.Open();
                using var ms = new MemoryStream();
                var buf = new byte[81920];
                int n;
                while ((n = s.Read(buf, 0, buf.Length)) > 0)
                {
                    budget -= n;
                    if (budget < 0) throw new ImportException("The zip expands to more than 30 MB.");
                    if (ms.Length + n > max) throw new ImportException(tooBig); // whatever the header claimed
                    ms.Write(buf, 0, n);
                }
                return ms.ToArray();
            }
            string Text(ZipArchiveEntry e, long max) => Encoding.UTF8.GetString(Read(e, max)).TrimStart('﻿');

            var result = new ImportedSystem();
            if (files.TryGetValue("tokens.json", out var tokens))
            {
                try { result.Tokens = JsonNode.Parse(Text(tokens, MaxTokensBytes)); }
                catch (System.Text.Json.JsonException) { throw new ImportException("tokens.json is not valid JSON."); }
            }
            if (files.TryGetValue("design-system.json", out var meta))
            {
                try { result.Title = (JsonNode.Parse(Text(meta, MaxMetaBytes)) as JsonObject)?["title"]?.GetValue<string>(); }
                catch (Exception ex) when (ex is System.Text.Json.JsonException or InvalidOperationException) { throw new ImportException("design-system.json is not valid."); }
            }
            if (files.TryGetValue("components/bundle.css", out var css)) result.Styles = Text(css, MaxCssBytes);

            foreach (var (path, entry) in files.OrderBy(f => f.Key, StringComparer.Ordinal))
            {
                var parts = path.Split('/');
                if (parts is ["components", var name, "preview.html"])
                {
                    if (!ComponentNameRx().IsMatch(name)) throw new ImportException($"Invalid component name: {name}");
                    var (group, subtitle, height, html) = ParseCard(Text(entry, MaxPreviewBytes));
                    var readme = files.TryGetValue($"components/{name}/README.md", out var r) ? Text(r, MaxReadmeBytes) : "";
                    result.Components.Add(new ImportedComponent(name, group, subtitle, height, readme, html));
                }
                else if (parts is [var md] && md.EndsWith(".md", StringComparison.OrdinalIgnoreCase))
                {
                    var stem = md[..^3];
                    var slug = md.Equals("README.md", StringComparison.Ordinal) ? "readme" : NonSlugRx().Replace(stem.ToLowerInvariant(), "-").Trim('-');
                    if (slug.Length is 0 or > 100) throw new ImportException($"Cannot make a page slug from {md}");
                    if (result.Docs.Any(d => d.Slug == slug)) throw new ImportException($"Two markdown files map to the page slug \"{slug}\".");
                    var markdown = Text(entry, MaxMarkdownBytes);
                    var heading = markdown.Split('\n').FirstOrDefault(l => l.StartsWith("# "))?.Substring(2).Trim();
                    var title = string.IsNullOrEmpty(heading) ? stem : heading;
                    result.Docs.Add(new ImportedDoc(slug, title.Length > 200 ? title[..200] : title, markdown, slug == "readme" ? 0 : 1));
                }
                else if (parts is ["assets", var group, var file] && AssetRules.ContentTypeFor(file) is { } type)
                {
                    if (!AssetRules.IsSafeName(group, 100) || !AssetRules.IsSafeName(file, 255)) throw new ImportException($"Invalid asset name: {path}");
                    var bytes = Read(entry, AssetRules.MaxBytes);
                    result.Assets.Add(new ImportedAsset(group, file, type, bytes));
                }
                else if (path is not ("tokens.json" or "design-system.json" or "components/bundle.css") && parts is not ["components", _, "README.md"])
                    result.Ignored.Add(path);
            }
            if (result.Components.Count > Quotas.ComponentsPerSystem) throw new ImportException($"The zip has more than {Quotas.ComponentsPerSystem} components.");
            if (result.Docs.Count > Quotas.DocsPerSystem) throw new ImportException($"The zip has more than {Quotas.DocsPerSystem} Markdown pages.");
            if (result.Assets.Count > Quotas.AssetsPerSystem) throw new ImportException($"The zip has more than {Quotas.AssetsPerSystem} assets.");
            return result;
        }
    }

    /// <summary>Splits the optional <c>&lt;!-- @dsCard group="Actions" height=96 subtitle="…" --&gt;</c> first line from the HTML.</summary>
    public static (string Group, string? Subtitle, int Height, string Html) ParseCard(string html)
    {
        string group = "Components"; string? subtitle = null; var height = 160;
        var m = CardHeaderRx().Match(html);
        if (!m.Success) return (group, subtitle, height, html);
        foreach (Match a in AttrRx().Matches(m.Groups["attrs"].Value))
        {
            var v = a.Groups["q"].Success ? a.Groups["q"].Value : a.Groups["u"].Value;
            switch (a.Groups["k"].Value)
            {
                case "group" when v.Length > 0: group = v; break;
                case "subtitle" when v.Length > 0: subtitle = v; break;
                case "height" when int.TryParse(v, out var h): height = h; break;
            }
        }
        return (group, subtitle, height, html[m.Length..]);
    }
}
