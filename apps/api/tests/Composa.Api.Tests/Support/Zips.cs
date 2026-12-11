using System.IO.Compression;

namespace Composa.Api.Tests.Support;

public static class Zips
{
    public static string FixtureDir => Path.Combine(AppContext.BaseDirectory, "Fixtures", "workify");

    public static byte[] Make(IEnumerable<(string Path, byte[] Bytes)> entries)
    {
        var ms = new MemoryStream();
        using (var z = new ZipArchive(ms, ZipArchiveMode.Create, true))
            foreach (var (p, b) in entries) { using var s = z.CreateEntry(p).Open(); s.Write(b); }
        return ms.ToArray();
    }

    public static byte[] Make(params (string Path, string Text)[] entries) => Make(entries.Select(e => (e.Path, System.Text.Encoding.UTF8.GetBytes(e.Text))));

    /// <summary>The Workify fixture folder zipped in memory, optionally under a leading project/ folder.</summary>
    public static byte[] Fixture(string prefix = "") =>
        Make(Directory.EnumerateFiles(FixtureDir, "*", SearchOption.AllDirectories)
            .Select(f => (prefix + Path.GetRelativePath(FixtureDir, f).Replace('\\', '/'), File.ReadAllBytes(f))));
}
