import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, countChanges, describeIssuePath, diffSnapshots, summarizeDiff, parseColor, toTailwindTheme, tokensToCss, validateTokenDocument, type Snapshot, type TokenDocument } from "./index.ts";

const fixture = JSON.parse(
  readFileSync(new URL("../../../apps/api/tests/Composa.Api.Tests/Fixtures/workify/tokens.json", import.meta.url), "utf8"),
) as TokenDocument;

describe("tokensToCss", () => {
  const css = tokensToCss(fixture);
  it("emits colours, families and type styles", () => {
    expect(css).toContain("--color-primary: #7b1113;");
    expect(css).toContain("--font-text:");
    expect(css).toContain("--text-display-lg:");
    expect(css).toContain("--text-display-lg--line-height:");
    expect(css.startsWith(":root {")).toBe(true);
  });
  it("tailwind theme wraps the same declarations", () => {
    const tw = toTailwindTheme(fixture);
    expect(tw.startsWith('@import "tailwindcss";\n@theme {')).toBe(true);
    expect(tw).toContain("--color-primary: #7b1113;");
  });
});

describe("CSS export safety", () => {
  it("drops values that could end the declaration, inject rules or @import", () => {
    const doc = { name: "x", color: { tokens: [
      { name: "color-ok", value: "#0b5d7a" },
      { name: "color-evil", value: "red; } body{display:none} @import url(https://evil.example/x.css); :root{ --x: red" },
    ] }, type: { families: { sans: '"Inter", system-ui, sans-serif', "x;}": "red" } } } as unknown as TokenDocument;
    for (const out of [tokensToCss(doc), toTailwindTheme(doc)]) {
      expect(out).toContain("--color-ok: #0b5d7a;");
      expect(out).toContain('--font-sans: "Inter", system-ui, sans-serif;');
      expect(out).not.toContain("evil");
      expect(out).not.toContain("display:none");
      expect(out).not.toContain("x;}");
    }
  });
});

describe("validateTokenDocument", () => {
  it("accepts the fixture", () => expect(validateTokenDocument(fixture)).toEqual([]));
  it("rejects duplicate names across categories", () => {
    const doc = { color: { tokens: [{ name: "a", value: "#fff" }] }, spacing: { tokens: [{ name: "a", value: "1px" }] } };
    expect(validateTokenDocument(doc).some((i) => i.message.includes("already used"))).toBe(true);
  });
  it("rejects bad names", () => {
    expect(validateTokenDocument({ color: { tokens: [{ name: "Bad Name", value: "x" }] } })).not.toEqual([]);
  });
  it("reports an empty name once, as required", () => {
    expect(validateTokenDocument({ spacing: { tokens: [{ name: "", value: "4px" }] } }))
      .toEqual([{ path: "spacing.tokens.0.name", message: "Name is required" }]);
  });
  it("describes issue locations in plain words", () => {
    const doc = { spacing: { tokens: [{ name: "Space X", value: "4px" }] }, type: { groups: [{ name: "Body", styles: [{ name: "" }] }] } };
    expect(describeIssuePath("spacing.tokens.0.name", doc)).toBe('Spacing token 1 ("Space X") – Name');
    expect(describeIssuePath("type.groups.0.styles.0.name", doc)).toBe('Typography group 1 ("Body"), style 1 – Name');
    expect(describeIssuePath("name", doc)).toBe("name");
  });
  it("keeps unknown keys", () => {
    const r = validateTokenDocument({ extra: 1 });
    expect(r).toEqual([]);
  });
});

describe("contrast", () => {
  it("maroon on white is about 10.9", () => expect(contrastRatio("#7b1113", "#ffffff")).toBeCloseTo(10.9, 1));
  it("blends a translucent colour onto the background", () => {
    expect(contrastRatio("rgba(0,0,0,0.08)", "#ffffff")).toBeCloseTo(1.2, 1);
    expect(contrastRatio("rgb(0 0 0 / 50%)", "#ffffff")).toBeCloseTo(contrastRatio("#808080", "#ffffff")!, 1);
    expect(contrastRatio("rgb(0,0,0)", "#ffffff")).toBeCloseTo(21, 1);
  });
  it("parses forms", () => {
    expect(parseColor("#fff")).toEqual([255, 255, 255]);
    expect(parseColor("rgb(0 0 0 / 0.2)")).toEqual([0, 0, 0]);
    expect(parseColor("rgba(10, 20, 30, .5)")).toEqual([10, 20, 30]);
    expect(parseColor("var(--x)")).toBeNull();
    expect(contrastRatio("nope", "#fff")).toBeNull();
  });
});

describe("diffSnapshots", () => {
  const base: Snapshot = {
    format: 1, name: "x", description: "", styles: "",
    tokens: { color: { tokens: [{ name: "a", value: "1" }, { name: "b", value: "2" }] } },
    components: [{ name: "Btn", group: "g", height: 100, readme: "", previewHtml: "<b/>" }],
    docs: [{ slug: "readme", title: "R", markdown: "x", order: 0 }], assets: [],
  };
  it("detects added/removed/changed", () => {
    const next: Snapshot = {
      ...base,
      tokens: { color: { tokens: [{ name: "a", value: "9" }, { name: "c", value: "3" }] } },
      components: [], docs: [{ slug: "readme", title: "R", markdown: "x", order: 0 }, { slug: "n", title: "N", markdown: "", order: 1 }],
    };
    const d = diffSnapshots(base, next);
    expect(d.tokens).toEqual({ added: ["c"], removed: ["b"], changed: ["a"] });
    expect(d.components.removed).toEqual(["Btn"]);
    expect(d.docs).toEqual({ added: ["n"], removed: [], changed: [] });
  });
  it("covers details, shared styles and assets, and summarises for release notes", () => {
    const asset = { group: "logos", fileName: "a.svg", contentType: "image/svg+xml", size: 1, sha256: "aa" };
    const a: Snapshot = { ...base, assets: [asset] };
    const b: Snapshot = { ...base, name: "y", styles: ".x{}", assets: [{ ...asset, sha256: "bb" }, { ...asset, fileName: "b.png" }] };
    const d = diffSnapshots(a, b);
    expect(d.details.changed).toEqual(["Name"]);
    expect(d.styles.changed).toEqual(["Shared CSS"]);
    expect(d.assets).toEqual({ added: ["logos/b.png"], removed: [], changed: ["logos/a.svg"] });
    expect(countChanges(d)).toBe(4);
    expect(summarizeDiff(d)).toBe("- Details: changed Name\n- Shared styles: changed Shared CSS\n- Assets: added logos/b.png; changed logos/a.svg");
  });
  it("shortens long lists in the summary", () => {
    const many: Snapshot = { ...base, tokens: { color: { tokens: Array.from({ length: 400 }, (_, i) => ({ name: `color-token-number-${i}`, value: "#fff" })) } } };
    const s = summarizeDiff(diffSnapshots(base, many));
    expect(s).toMatch(/and 385 more; removed a, b$/);
    expect(s.length).toBeLessThan(1000);
  });
  it("ignores key order (stored releases come back with keys reordered)", () => {
    const reordered = { ...base, components: [{ previewHtml: "<b/>", readme: "", height: 100, group: "g", name: "Btn" }] } as Snapshot;
    expect(countChanges(diffSnapshots(base, reordered))).toBe(0);
  });
  it("finds nothing between identical snapshots", () => {
    const d = diffSnapshots(base, structuredClone(base));
    expect(countChanges(d)).toBe(0);
    expect(summarizeDiff(d)).toBe("");
  });
});
