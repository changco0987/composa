using System.Text.RegularExpressions;
using Composa.Api.Shared;
using Mono.Cecil;
using Mono.Cecil.Cil;
using NetArchTest.Rules;

namespace Composa.Api.Tests;

public partial class ArchitectureTests
{
    private static readonly string[] Modules = ["Identity", "DesignSystems", "Tokens", "Components", "Docs", "Assets", "Releases", "Mcp"];
    private static readonly System.Reflection.Assembly Api = typeof(AppDbContext).Assembly;

    [GeneratedRegex(@"Composa\.Api\.Modules\.(?<m>\w+)\.(?<s>\w+)")] private static partial Regex ModuleRef();

    /// <summary>Fails a type if anything it uses (signatures, fields, method bodies, attributes, nested types) lives in module <c>other</c> outside its Contracts namespace.</summary>
    private sealed class OnlyContractsOf(string other) : ICustomRule
    {
        public bool MeetsRule(TypeDefinition type) => !Violations(type, other).Any();
    }

    private static IEnumerable<string> Violations(TypeDefinition type, string other) =>
        References(type).Select(r => r.FullName).Distinct()
            .SelectMany(n => ModuleRef().Matches(n).Select(m => (m.Groups["m"].Value, m.Groups["s"].Value, n)))
            .Where(x => x.Item1 == other && x.Item2 != "Contracts").Select(x => x.n);

    private static IEnumerable<TypeReference> References(TypeDefinition t)
    {
        if (t.BaseType != null) yield return t.BaseType;
        foreach (var i in t.Interfaces) yield return i.InterfaceType;
        foreach (var a in t.CustomAttributes) yield return a.AttributeType;
        foreach (var f in t.Fields) yield return f.FieldType;
        foreach (var p in t.Properties) yield return p.PropertyType;
        foreach (var m in t.Methods)
        {
            yield return m.ReturnType;
            foreach (var p in m.Parameters) yield return p.ParameterType;
            if (!m.HasBody) continue;
            foreach (var v in m.Body.Variables) yield return v.VariableType;
            foreach (var ins in m.Body.Instructions)
                switch (ins.Operand)
                {
                    case TypeReference tr: yield return tr; break;
                    case FieldReference fr: yield return fr.DeclaringType; yield return fr.FieldType; break;
                    case MethodReference mr:
                        yield return mr.DeclaringType; yield return mr.ReturnType;
                        foreach (var p in mr.Parameters) yield return p.ParameterType;
                        break;
                }
        }
        foreach (var n in t.NestedTypes) foreach (var r in References(n)) yield return r;
    }

    public static IEnumerable<object[]> Pairs() =>
        from x in Modules from y in Modules where x != y select new object[] { x, y };

    [Theory]
    [MemberData(nameof(Pairs))]
    public void Module_uses_other_modules_only_through_their_Contracts(string x, string y)
    {
        var result = Types.InAssembly(Api).That().ResideInNamespace($"Composa.Api.Modules.{x}")
            .Should().MeetCustomRule(new OnlyContractsOf(y)).GetResult();
        Assert.True(result.IsSuccessful, $"{x} depends on non-contract types of {y}: " + string.Join(", ", result.FailingTypeNames ?? []));
    }

    [Fact]
    public void Scanner_detects_a_non_contract_dependency()
    {
        // Shared (not a module) legitimately references DesignSystems' entity, so the scanner must see it.
        var asm = AssemblyDefinition.ReadAssembly(Api.Location);
        var db = asm.MainModule.Types.Single(t => t.FullName == typeof(AppDbContext).FullName);
        Assert.NotEmpty(Violations(db, "DesignSystems"));
    }
}
