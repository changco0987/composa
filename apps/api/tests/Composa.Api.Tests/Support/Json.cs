using System.Text.Json.Nodes;

namespace Composa.Api.Tests.Support;

public static class JsonExt
{
    public static Guid Guid(this JsonNode n, string key) => System.Guid.Parse((string)n[key]!);
    public static bool Same(JsonNode? a, JsonNode? b) => JsonNode.DeepEquals(a, b);
}
