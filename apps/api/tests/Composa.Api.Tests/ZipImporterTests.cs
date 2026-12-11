using Composa.Api.Modules.Releases;
using Composa.Api.Tests.Support;

namespace Composa.Api.Tests;

public class ZipImporterTests
{
    private static ImportedSystem Parse(byte[] zip) => ZipImporter.Parse(new MemoryStream(zip));

    [Theory]
    [InlineData("")]
    [InlineData("project/")]
    public void Parses_the_workify_fixture(string prefix)
    {
        var r = Parse(Zips.Fixture(prefix));
        var expected = Directory.GetDirectories(Path.Combine(Zips.FixtureDir, "components")).Count(d => File.Exists(Path.Combine(d, "preview.html")));
        Assert.Equal(expected, r.Components.Count);
        Assert.Equal(14, r.Components.Count);
        Assert.NotNull(r.Tokens);
        Assert.False(string.IsNullOrWhiteSpace(r.Styles));
        Assert.Equal(["readme", "wireframes"], r.Docs.Select(d => d.Slug).Order().ToArray());
        Assert.Equal(0, r.Docs.Single(d => d.Slug == "readme").Order);
        Assert.Equal("Workify", r.Docs.Single(d => d.Slug == "readme").Title);
        Assert.Empty(r.Assets); // only a README in assets/Logos, which is ignored
    }

    [Fact]
    public void Parses_dsCard_header_and_strips_it()
    {
        var button = Parse(Zips.Fixture()).Components.Single(c => c.Name == "Button");
        Assert.Equal("Actions", button.Group);
        Assert.Equal(96, button.Height);
        Assert.Equal("Static rendition", button.Subtitle);
        Assert.DoesNotContain("@dsCard", button.PreviewHtml);
        Assert.StartsWith("<div", button.PreviewHtml);
        Assert.False(string.IsNullOrWhiteSpace(button.Readme));
    }

    [Fact]
    public void Missing_header_uses_defaults()
    {
        var c = Parse(Zips.Make(("tokens.json", "{}"), ("components/Plain/preview.html", "<p>x</p>"))).Components.Single();
        Assert.Equal(("Components", null, 160, "<p>x</p>"), (c.Group, c.Subtitle, c.Height, c.PreviewHtml));
    }

    [Theory]
    [InlineData("../x")]
    [InlineData("components/../../x")]
    [InlineData("/etc/passwd")]
    [InlineData("components\\Button\\preview.html")]
    public void Rejects_bad_paths(string path) =>
        Assert.Throws<ImportException>(() => Parse(Zips.Make(("tokens.json", "{}"), (path, "x"))));

    [Fact]
    public void Rejects_bad_component_name() =>
        Assert.Throws<ImportException>(() => Parse(Zips.Make(("components/bad$name/preview.html", "x"))));

    [Fact]
    public void Rejects_too_many_entries() =>
        Assert.Throws<ImportException>(() => Parse(Zips.Make(Enumerable.Range(0, 1001).Select(i => ($"extra/{i}.txt", "x")).ToArray())));

    [Fact]
    public void Rejects_oversize_decompressed_content()
    {
        var zip = Zips.Make([("components/bundle.css", new byte[51 * 1024 * 1024])]); // compresses to ~50 KB
        Assert.True(zip.Length < ZipImporter.MaxZipBytes);
        Assert.Throws<ImportException>(() => Parse(zip));
    }

    [Fact]
    public void Rejects_oversize_zip() =>
        Assert.Throws<ImportException>(() => ZipImporter.Parse(new MemoryStream(new byte[21 * 1024 * 1024])));

    [Fact]
    public void Rejects_non_zip() =>
        Assert.Throws<ImportException>(() => Parse("not a zip"u8.ToArray()));

    [Fact]
    public void Imports_only_allowed_asset_types_and_rejects_big_ones()
    {
        var ok = Parse(Zips.Make([("assets/Logos/a.svg", "<svg/>"u8.ToArray()), ("assets/Logos/b.exe", [1]), ("assets/Logos/README.md", "x"u8.ToArray())]));
        Assert.Equal("image/svg+xml", ok.Assets.Single().ContentType);
        Assert.Throws<ImportException>(() => Parse(Zips.Make([("assets/Logos/a.png", new byte[2 * 1024 * 1024 + 1])])));
    }
}
