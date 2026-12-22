using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Composa.Api.Modules.Tokens.Contracts;

/// <summary>Server-authoritative TokenDocument validation (mirrored by the Zod schema in packages/schemas).</summary>
public static partial class TokenDocumentValidator
{
    public const int MaxBytes = 512 * 1024;

    [GeneratedRegex("^[a-z0-9][a-z0-9-]{0,99}$")] private static partial Regex NameRx();

    /// <param name="checkCss">Refuse values that could break out of a CSS declaration. Off when restoring saved data (older
    /// releases may hold such values); the CSS export skips them anyway.</param>
    public static List<string> Validate(JsonNode? doc, bool checkCss = true)
    {
        var errors = new List<string>();
        if (doc is not JsonObject root) return ["Tokens must be a JSON object."];
        if (Encoding.UTF8.GetByteCount(root.ToJsonString()) > MaxBytes) return ["Tokens document is larger than 512 KB."];

        var names = new HashSet<string>();
        void Token(JsonObject t, string path, bool needsValue)
        {
            if (errors.Count >= 50) return;
            if (t["name"] is not JsonValue nv || !nv.TryGetValue<string>(out var name) || name.Length == 0)
                errors.Add($"{path}: name is required.");
            else if (!NameRx().IsMatch(name))
                errors.Add($"{path}: name \"{name}\" must use lowercase letters, numbers and dashes, like space-4 (up to 100 characters).");
            else if (!names.Add(name)) errors.Add($"{path}: name \"{name}\" is already used by another token. Names must be unique.");
            var value = t["value"];
            if (value is not null || needsValue)
                if (value is not JsonValue vv || !vv.TryGetValue<string>(out var s) || s.Length > 500) errors.Add($"{path}: value must be text of at most 500 characters.");
                else if (!CssSafe(s)) errors.Add($"{path}: value can't contain ; {{ }} < > @, line breaks or end with \\ (it's written into CSS as is).");
            if (t["usage"] is { } u && (u is not JsonValue uv || !uv.TryGetValue<string>(out var us) || us.Length > 2000)) errors.Add($"{path}: usage must be text of at most 2000 characters.");
        }

        JsonArray? Array(JsonNode? parent, string key, string path, bool required)
        {
            var n = (parent as JsonObject)?[key];
            if (n is JsonArray a) return a;
            if (n is not null || required) errors.Add($"{path} must be an array.");
            return null;
        }

        void TokenList(string section, JsonNode? node)
        {
            if (node is null) return;
            if (node is not JsonObject) { errors.Add($"{section} must be an object."); return; }
            var arr = Array(node, "tokens", $"{section}.tokens", true);
            for (var i = 0; arr is not null && i < arr.Count; i++)
                if (arr[i] is JsonObject t) Token(t, $"{char.ToUpperInvariant(section[0])}{section[1..]} token {i + 1}", true); else errors.Add($"{section}.tokens[{i}] must be an object.");
        }

        // Field shapes must match the Zod schema in packages/schemas, or the editor can't open what the server accepted.
        // A backslash may escape (CSS-escaped font names), but not at the end, where it would escape the closing ";".
        bool CssSafe(string s) => !checkCss || (!s.EndsWith('\\') && !s.Any(c => c is ';' or '{' or '}' or '<' or '>' or '@' || char.IsControl(c)));
        bool IsString(JsonNode? n, int max = int.MaxValue) => n is JsonValue v && v.TryGetValue<string>(out var str) && str.Length <= max;
        bool IsNumber(JsonNode? n) => n is JsonValue v && v.GetValueKind() == System.Text.Json.JsonValueKind.Number;
        void Optional(JsonObject o, string key, string path, Func<JsonNode?, bool> ok, string what)
        {
            if (o[key] is { } n && !ok(n)) errors.Add($"{path}.{key} must be {what}.");
        }

        Optional(root, "name", "tokens", n => IsString(n), "a string");
        Optional(root, "version", "tokens", IsNumber, "a number");
        if (root["color"] is JsonObject color)
        {
            var themes = Array(color, "themes", "color.themes", false);
            for (var i = 0; themes is not null && i < themes.Count; i++)
                if (themes[i] is not JsonObject th || !IsString(th["id"]) || !IsString(th["name"])) errors.Add($"color.themes[{i}] needs string id and name.");
        }

        TokenList("color", root["color"]);
        TokenList("spacing", root["spacing"]);
        TokenList("radius", root["radius"]);
        TokenList("shadow", root["shadow"]);

        if (root["type"] is { } type)
        {
            if (type is not JsonObject) errors.Add("type must be an object.");
            else
            {
                Array(type, "fonts", "type.fonts", false);
                if (type["families"] is { } f && (f is not JsonObject fo || fo.Any(kv => !IsString(kv.Value)))) errors.Add("type.families must be an object of strings.");
                else if (type["families"] is JsonObject fam && fam.Any(kv => !CssSafe((string)kv.Value!)))
                    errors.Add("type.families: values can't contain ; { } < > @, line breaks or end with \\.");
                var groups = Array(type, "groups", "type.groups", false);
                for (var g = 0; groups is not null && g < groups.Count; g++)
                {
                    if (groups[g] is not JsonObject grp) { errors.Add($"type.groups[{g}] must be an object."); continue; }
                    if (!IsString(grp["name"])) errors.Add($"type.groups[{g}].name must be a string.");
                    Optional(grp, "family", $"type.groups[{g}]", n => IsString(n), "a string");
                    var styles = Array(grp, "styles", $"type.groups[{g}].styles", true);
                    for (var i = 0; styles is not null && i < styles.Count; i++)
                    {
                        if (styles[i] is not JsonObject st) { errors.Add($"type.groups[{g}].styles[{i}] must be an object."); continue; }
                        var sp = $"type.groups[{g}].styles[{i}]";
                        Token(st, $"Typography group {g + 1}, style {i + 1}", false);
                        // Written into exported CSS as is, like token values.
                        Optional(st, "fontSize", sp, n => IsString(n, 500) && CssSafe((string)n!), "a string of at most 500 characters without ; { } < > @ or line breaks");
                        foreach (var key in new[] { "lineHeight", "letterSpacing", "fontWeight" })
                            Optional(st, key, sp, n => (IsString(n, 500) && CssSafe((string)n!)) || IsNumber(n), "a string (without ; { } < > @ or line breaks) or a number");
                    }
                }
            }
        }
        return errors;
    }
}
