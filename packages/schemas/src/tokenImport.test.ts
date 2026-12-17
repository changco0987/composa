import { describe, expect, it } from "vitest";
import { TokenDocumentSchema } from "./tokens.ts";
import { importTokens, mergeTokens, replaceTokens } from "./tokenImport.ts";

describe("importTokens", () => {
  it("reads W3C/DTCG with group types, aliases and composite values", () => {
    const r = importTokens(JSON.stringify({
      color: { $type: "color", base: { red: { $value: "#ff0000" } }, brand: { primary: { $value: "{color.base.red}", $description: "Buttons" }, ink: { $value: { colorSpace: "srgb", components: [0, 0, 0], hex: "#000000" } } } },
      space: { $type: "dimension", sm: { $value: { value: 4, unit: "px" } } },
      radius: { md: { $type: "dimension", $value: "8px" } },
      elevation: { card: { $type: "shadow", $value: { color: "#0003", offsetX: "0px", offsetY: "1px", blur: "3px", spread: "0px" } } },
      font: { body: { $type: "fontFamily", $value: ["Inter", "system-ui"] }, w: { $type: "fontWeight", $value: 600 } },
      heading: { $type: "typography", $value: { fontFamily: "Inter", fontSize: "32px", fontWeight: 700, lineHeight: 1.2, letterSpacing: "0px" } },
    }));
    expect(r.format).toBe("dtcg");
    expect(r.tokens.color!.tokens).toEqual([
      { name: "color-base-red", value: "#ff0000" },
      { name: "color-brand-primary", value: "#ff0000", usage: "Buttons" },
      { name: "color-brand-ink", value: "#000000" },
    ]);
    expect(r.tokens.spacing!.tokens).toEqual([{ name: "space-sm", value: "4px" }]);
    expect(r.tokens.radius!.tokens).toEqual([{ name: "radius-md", value: "8px" }]);
    expect(r.tokens.shadow!.tokens[0].value).toBe("0px 1px 3px 0px #0003");
    expect(r.tokens.type!.families).toEqual({ "font-body": "Inter, system-ui", inter: "Inter" });
    expect(r.tokens.type!.groups![0].styles[0]).toMatchObject({ name: "heading", fontSize: "32px", fontWeight: 700, lineHeight: 1.2 });
    expect(r.skipped).toEqual(['font.w: type "fontWeight" isn\'t supported']);
    expect(TokenDocumentSchema.safeParse(r.tokens).success).toBe(true);
  });

  it("reads Tokens Studio with sets, drops the set name and follows references", () => {
    const r = importTokens(JSON.stringify({
      global: { colors: { blue: { value: "#0000ff", type: "color" }, accent: { value: "{colors.blue}", type: "color" } }, radii: { lg: { value: "12", type: "borderRadius" } },
        shadow: { value: [{ x: 0, y: 2, blur: 4, spread: 0, color: "#000", type: "dropShadow" }], type: "boxShadow" }, missing: { value: "{nope}", type: "color" } },
      $themes: [], $metadata: { tokenSetOrder: ["global"] },
    }));
    expect(r.format).toBe("tokens-studio");
    expect(r.tokens.color!.tokens.map((t) => [t.name, t.value])).toEqual([["colors-blue", "#0000ff"], ["colors-accent", "#0000ff"]]);
    expect(r.tokens.radius!.tokens).toEqual([{ name: "radii-lg", value: "12" }]);
    expect(r.tokens.shadow!.tokens[0]).toEqual({ name: "shadow", value: "0px 2px 4px 0px #000" });
    expect(r.skipped).toEqual(["missing: refers to {nope}, which isn't in the file"]);
  });

  it("reads Style Dictionary and guesses categories from the path", () => {
    const r = importTokens(JSON.stringify({ color: { bg: { value: "#fff", comment: "Page" } }, size: { padding: { small: { value: "8px" } } }, misc: { thing: { value: "abc" } } }));
    expect(r.format).toBe("style-dictionary");
    expect(r.tokens.color!.tokens).toEqual([{ name: "color-bg", value: "#fff", usage: "Page" }]);
    expect(r.tokens.spacing!.tokens).toEqual([{ name: "size-padding-small", value: "8px" }]);
    expect(r.skipped).toEqual(["misc.thing: couldn't tell what kind of token this is"]);
  });

  it("reads CSS variables, resolving var() and skipping what Composa doesn't keep", () => {
    const r = importTokens(`/* theme */ :root {\n --brand: #7b1113;\n --link: var(--brand);\n --space-2: 8px;\n --radius-lg: 12px;\n --shadow-card: 0 1px 2px #0002;\n --font-sans: Inter, sans-serif;\n --font-size-lg: 18px; }`, "theme.css");
    expect(r.format).toBe("css");
    expect(r.tokens.color!.tokens).toEqual([{ name: "brand", value: "#7b1113" }, { name: "link", value: "#7b1113" }]);
    expect(r.tokens.spacing!.tokens).toEqual([{ name: "space-2", value: "8px" }]);
    expect(r.tokens.radius!.tokens).toEqual([{ name: "radius-lg", value: "12px" }]);
    expect(r.tokens.shadow!.tokens).toEqual([{ name: "shadow-card", value: "0 1px 2px #0002" }]);
    expect(r.tokens.type!.families).toEqual({ "font-sans": "Inter, sans-serif" });
    expect(r.skipped).toEqual(['font-size-lg: type "font-size-lg" isn\'t supported']);
  });

  it("passes a Composa tokens.json through and explains bad input", () => {
    const doc = { color: { tokens: [{ name: "a", value: "#fff" }] }, spacing: { tokens: [{ name: "s", value: "4px" }] } };
    expect(importTokens(JSON.stringify(doc))).toMatchObject({ format: "composa", count: 2, skipped: [] });
    expect(() => importTokens("")).toThrow("empty");
    expect(() => importTokens("{ nope", "x.json")).toThrow("isn't valid JSON");
    expect(() => importTokens("{}")).toThrow("No tokens were found");
    expect(() => importTokens(":root { color: red }", "a.css")).toThrow("No CSS variables");
  });

  it("makes names unique across categories", () => {
    const r = importTokens(JSON.stringify({ a: { $type: "color", $value: "#fff" }, b: { a: { $type: "spacing", $value: "1px" } }, "a!": { $type: "spacing", $value: "2px" } }));
    expect([...r.tokens.color!.tokens, ...r.tokens.spacing!.tokens].map((t) => t.name)).toEqual(["a", "b-a", "a-2"]);
  });
});

describe("importTokens: what it leaves out", () => {
  it("keeps the first of a token defined again by another theme, and says so", () => {
    const r = importTokens(":root { --bg: #fff; --fg: var(--bg); }\n.dark { --bg: #000; }", "t.css");
    expect(r.tokens.color!.tokens).toEqual([{ name: "bg", value: "#fff" }, { name: "fg", value: "#fff" }]);
    expect(r.skipped).toEqual(["bg: defined more than once (another theme or mode?); kept the first"]);
  });
  it("doesn't treat font sizes, border widths or unknown dimensions as spacing", () => {
    const r = importTokens(JSON.stringify({ font: { size: { body: { $type: "dimension", $value: "16px" } } }, border: { width: { thin: { $type: "dimension", $value: "1px" } } },
      breakpoint: { md: { $type: "dimension", $value: "768px" } }, space: { md: { $type: "dimension", $value: "8px" } } }));
    expect(r.tokens.spacing!.tokens).toEqual([{ name: "space-md", value: "8px" }]);
    expect(r.skipped).toHaveLength(3);
  });
});

describe("merge and replace", () => {
  const current = { name: "DS", color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "primary", value: "#111", usage: "Brand" }] }, spacing: { tokens: [{ name: "gap", value: "4px" }] } };
  it("merge updates same names, adds new ones, keeps the rest, never collides across categories", () => {
    const out = mergeTokens(current, { color: { tokens: [{ name: "primary", value: "#222" }, { name: "accent", value: "#333" }, { name: "gap", value: "#444" }] } }) as typeof current;
    expect(out.color.tokens).toEqual([{ name: "primary", value: "#222", usage: "Brand" }, { name: "accent", value: "#333" }, { name: "gap-2", value: "#444" }]);
    expect(out.spacing.tokens).toEqual([{ name: "gap", value: "4px" }]);
    expect(out.color.themes).toEqual(current.color.themes);
    expect(TokenDocumentSchema.safeParse(out).success).toBe(true);
  });
  it("replace swaps only the kinds the file has, keeping themes, fonts and the rest", () => {
    const withType = { ...current, type: { fonts: [{ family: "Inter" }], families: { body: "Inter" }, groups: [{ name: "Body", family: "body", styles: [{ name: "body", fontSize: "16px" }] }] } };
    const out = replaceTokens(withType, { radius: { tokens: [{ name: "r", value: "2px" }] }, color: { tokens: [{ name: "x", value: "#000" }] } });
    expect(out).toEqual({ ...withType, radius: { tokens: [{ name: "r", value: "2px" }] }, color: { tokens: [{ name: "x", value: "#000" }], themes: current.color.themes } });
    const typed = replaceTokens(withType, { type: { families: { ui: "Roboto" }, groups: [] } }) as typeof withType;
    expect(typed.type).toEqual({ fonts: withType.type.fonts, families: { ui: "Roboto" }, groups: [] });
  });
  it("merge renames a text style whose name a token already has, and the other way round", () => {
    const cur = { color: { tokens: [{ name: "heading", value: "#000" }] }, type: { families: {}, groups: [{ name: "G", styles: [{ name: "title", fontSize: "20px" }] }] } };
    const out = mergeTokens(cur, { spacing: { tokens: [{ name: "title", value: "4px" }] }, type: { groups: [{ name: "Imported", styles: [{ name: "heading", fontSize: "32px" }] }] } }) as typeof cur & { spacing: { tokens: { name: string }[] } };
    expect(out.spacing.tokens[0].name).toBe("title-2");
    expect(out.type.groups[1].styles[0].name).toBe("heading-2");
    expect(TokenDocumentSchema.safeParse(out).success).toBe(true);
  });
});
