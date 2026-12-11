using System.Text.Json.Nodes;
using Composa.Api.Modules.Tokens.Contracts;
using Composa.Api.Tests.Support;

namespace Composa.Api.Tests;

public class TokenValidatorTests
{
    private static JsonNode Doc(string colorTokens) => JsonNode.Parse($$$"""{"name":"x","version":1,"color":{"themes":[],"tokens":[{{{colorTokens}}}]}}""")!;

    [Fact]
    public void Fixture_tokens_are_valid() =>
        Assert.Empty(TokenDocumentValidator.Validate(JsonNode.Parse(File.ReadAllText(Path.Combine(Zips.FixtureDir, "tokens.json")))));

    [Fact]
    public void Duplicate_name_is_invalid() =>
        Assert.NotEmpty(TokenDocumentValidator.Validate(Doc("""{"name":"a","value":"1"},{"name":"a","value":"2"}""")));

    [Fact]
    public void Name_is_unique_across_sections() =>
        Assert.NotEmpty(TokenDocumentValidator.Validate(JsonNode.Parse("""{"color":{"tokens":[{"name":"a","value":"1"}]},"spacing":{"tokens":[{"name":"a","value":"1"}]}}""")));

    [Theory]
    [InlineData("Upper")]
    [InlineData("-lead")]
    [InlineData("has space")]
    public void Bad_name_is_invalid(string name) =>
        Assert.NotEmpty(TokenDocumentValidator.Validate(Doc($$"""{"name":"{{name}}","value":"1"}""")));

    [Fact]
    public void Oversize_document_is_invalid()
    {
        var usage = new string('x', 2000);
        var tokens = string.Join(",", Enumerable.Range(0, 300).Select(i => $$"""{"name":"t{{i}}","value":"1","usage":"{{usage}}"}"""));
        Assert.Contains("512 KB", Assert.Single(TokenDocumentValidator.Validate(Doc(tokens))));
    }

    [Fact]
    public void Long_value_and_non_object_are_invalid()
    {
        Assert.NotEmpty(TokenDocumentValidator.Validate(Doc($$"""{"name":"a","value":"{{new string('v', 501)}}"}""")));
        Assert.NotEmpty(TokenDocumentValidator.Validate(JsonNode.Parse("[]")));
    }

    [Fact]
    public void Unknown_keys_are_allowed() =>
        Assert.Empty(TokenDocumentValidator.Validate(JsonNode.Parse("""{"meta":{"a":1},"extra":true,"color":{"tokens":[]}}""")));

    [Theory]
    [InlineData("""{"type":{"families":{"display":1}}}""")]
    [InlineData("""{"type":{"groups":[{"styles":[]}]}}""")]
    [InlineData("""{"type":{"groups":[{"name":"g","styles":[{"name":"s","fontSize":40}]}]}}""")]
    [InlineData("""{"type":{"groups":[{"name":"g","styles":[{"name":"s","fontWeight":true}]}]}}""")]
    [InlineData("""{"color":{"themes":[{"id":1}],"tokens":[]}}""")]
    [InlineData("""{"name":1}""")]
    public void Field_types_match_the_zod_schema(string json) =>
        Assert.NotEmpty(TokenDocumentValidator.Validate(JsonNode.Parse(json)));

    [Fact]
    public void Numeric_line_height_and_weight_are_allowed() =>
        Assert.Empty(TokenDocumentValidator.Validate(JsonNode.Parse("""{"type":{"groups":[{"name":"g","styles":[{"name":"s","lineHeight":1.2,"fontWeight":600,"fontSize":"17px"}]}]}}""")));
}
