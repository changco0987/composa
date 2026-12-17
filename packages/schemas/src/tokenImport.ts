import { TokenDocumentSchema } from "./tokens.ts";

/** Converts token files from other tools into Composa's tokens.json shape. Pure: no I/O. */

export type TokenFormat = "composa" | "dtcg" | "tokens-studio" | "style-dictionary" | "css";
export const TOKEN_FORMAT_NAMES: Record<TokenFormat, string> = {
  composa: "Composa tokens.json",
  dtcg: "W3C design tokens (DTCG)",
  "tokens-studio": "Tokens Studio for Figma",
  "style-dictionary": "Style Dictionary",
  css: "CSS variables",
};

type Tok = { name: string; value: string; usage?: string };
type TypeStyle = { name: string; fontSize?: string; lineHeight?: string | number; letterSpacing?: string | number; fontWeight?: string | number };
export interface ImportedTokens {
  color?: { tokens: Tok[] };
  spacing?: { tokens: Tok[] };
  radius?: { tokens: Tok[] };
  shadow?: { tokens: Tok[] };
  type?: { fonts?: unknown[]; families?: Record<string, string>; groups?: { name: string; family?: string; styles: TypeStyle[] }[] };
}
export interface TokenImport { format: TokenFormat; tokens: ImportedTokens; count: number; skipped: string[] }

type Doc = Record<string, unknown>;
const CATS = ["color", "spacing", "radius", "shadow"] as const;
type Cat = (typeof CATS)[number];
const MAX_SKIPPED_SHOWN = 50;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const COLOR_RE = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\(.*\))$/i;
const looksLikeColor = (v: string) => COLOR_RE.test(v.trim());

/** Which Composa category a token belongs in, from its declared type, then its path, then its value. */
function categorize(type: string | undefined, path: string[], value: unknown): Cat | "typography" | "fontFamily" | null {
  const t = (type ?? "").toLowerCase();
  const p = path.join(".").toLowerCase().replace(/[-_]/g, "."); // CSS names use dashes: "space-2" reads as space.2
  if (t === "color") return "color";
  if (["boxshadow", "shadow"].includes(t)) return "shadow";
  if (["borderradius", "radius"].includes(t)) return "radius";
  if (["spacing", "sizing", "space"].includes(t)) return "spacing";
  if (t === "typography") return "typography";
  if (["fontfamily", "fontfamilies"].includes(t)) return "fontFamily";
  if (t && t !== "dimension" && t !== "other") return null; // fontWeight, duration, number, opacity…: not something Composa keeps
  // Font sizes, line heights, border widths… are dimensions too, but not spacing.
  if (/(^|\.)(font|fonts|text|typography|line|letter|border|stroke|outline|breakpoint|breakpoints|screen|screens|duration|z|zindex|opacity)(\.|$)/.test(p)
    && !/(^|\.)(radius|radii|rounded|shadow|color|colors|colour|colours)(\.|$)/.test(p)) return null;
  if (/(^|\.)(radius|radii|rounded|borderradius)(\.|$)/.test(p)) return "radius";
  if (/(^|\.)(shadow|shadows|elevation|boxshadow)(\.|$)/.test(p)) return "shadow";
  if (/(^|\.)(color|colors|colour|colours|palette)(\.|$)/.test(p)) return "color";
  if (/(^|\.)(spacing|space|spaces|gap|size|sizes|sizing)(\.|$)/.test(p)) return "spacing";
  if (typeof value === "string" && looksLikeColor(value)) return "color";
  return null;
}

// ---- value formatting (DTCG 2025 objects, Tokens Studio composites) ----
function dim(v: unknown): string | undefined {
  if (typeof v === "number") return `${v}px`;
  if (typeof v === "string") return v;
  if (isObj(v) && "value" in v) return `${v.value}${v.unit ?? ""}`; // DTCG { value, unit }
  return undefined;
}
function color(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (isObj(v)) {
    if (typeof v.hex === "string") return v.hex; // DTCG 2025 { colorSpace, components, hex }
    if (Array.isArray(v.components) && typeof v.colorSpace === "string")
      return `color(${v.colorSpace} ${v.components.join(" ")}${v.alpha != null && v.alpha !== 1 ? ` / ${v.alpha}` : ""})`;
  }
  return undefined;
}
function shadow(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  const one = (s: unknown) => {
    if (!isObj(s)) return undefined;
    const x = dim(s.offsetX ?? s.x ?? 0), y = dim(s.offsetY ?? s.y ?? 0), blur = dim(s.blur ?? 0), spread = dim(s.spread ?? 0), c = color(s.color);
    const inset = s.inset === true || s.type === "innerShadow" ? "inset " : "";
    return c ? `${inset}${x} ${y} ${blur} ${spread} ${c}` : undefined;
  };
  if (Array.isArray(v)) { const parts = v.map(one); return parts.every(Boolean) ? parts.join(", ") : undefined; }
  return one(v);
}
function family(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v.map((f) => (/\s/.test(f) && !/^["']/.test(f) ? `"${f}"` : f)).join(", ");
  return undefined;
}

// ---- JSON token trees ----
interface Leaf { path: string[]; value: unknown; type?: string; description?: string }

function collectLeaves(root: Record<string, unknown>, dollar: boolean): Leaf[] {
  const leaves: Leaf[] = [];
  const walk = (node: Record<string, unknown>, path: string[], inherited?: string) => {
    const groupType = (dollar ? node.$type : undefined) as string | undefined ?? inherited;
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith("$") || !isObj(v)) continue;
      const valueKey = dollar ? "$value" : "value";
      if (valueKey in v) {
        const type = (v[dollar ? "$type" : "type"] as string | undefined) ?? (isObj(v.attributes) ? (v.attributes.category as string | undefined) : undefined) ?? groupType;
        leaves.push({ path: [...path, k], value: v[valueKey], type, description: (v[dollar ? "$description" : "description"] ?? v.comment) as string | undefined });
      } else walk(v, [...path, k], groupType);
    }
  };
  walk(root, []);
  return leaves;
}

/** Replaces {a.b.c} references with the referenced token's value (nested references followed, cycles refused). */
function resolver(leaves: Leaf[]) {
  const byPath = new Map([...leaves].reverse().map((l) => [l.path.join("."), l.value])); // reversed: the first definition wins, as in build()
  const resolve = (v: unknown, depth = 0): unknown => {
    if (depth > 10) throw new Error("reference chain too long or circular");
    if (typeof v === "string") {
      const whole = /^\{([^{}]+)\}$/.exec(v.trim());
      if (whole) {
        if (!byPath.has(whole[1])) throw new Error(`refers to {${whole[1]}}, which isn't in the file`);
        return resolve(byPath.get(whole[1]), depth + 1);
      }
      return v.replace(/\{([^{}]+)\}/g, (_m, ref: string) => {
        if (!byPath.has(ref)) throw new Error(`refers to {${ref}}, which isn't in the file`);
        const r = resolve(byPath.get(ref), depth + 1);
        return typeof r === "string" || typeof r === "number" ? String(r) : JSON.stringify(r);
      });
    }
    if (Array.isArray(v)) return v.map((x) => resolve(x, depth));
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x, depth)]));
    return v;
  };
  return resolve;
}

/** Builds Composa tokens from typed leaves. Names are made unique across categories, as Composa requires. */
function build(leaves: Leaf[], dropFirstSegment: boolean): { tokens: ImportedTokens; skipped: string[] } {
  const tokens: ImportedTokens = {};
  const skipped: string[] = [];
  const used = new Set<string>();
  const uniqueName = (path: string[]) => {
    const base = slug(path.join("-")) || "token";
    let n = base, i = 2;
    while (used.has(n)) n = `${base.slice(0, 96)}-${i++}`;
    used.add(n);
    return n;
  };
  const resolve = resolver(leaves.map((l) => ({ ...l, path: dropFirstSegment ? l.path.slice(1) : l.path })));
  const seen = new Set<string>();
  for (const leaf of leaves) {
    const path = dropFirstSegment && leaf.path.length > 1 ? leaf.path.slice(1) : leaf.path;
    const label = path.join(".");
    // Themes and modes (Tokens Studio light/dark sets, a CSS .dark block) define the same token again.
    if (seen.has(label)) { skipped.push(`${label}: defined more than once (another theme or mode?); kept the first`); continue; }
    seen.add(label);
    let value: unknown;
    try { value = resolve(leaf.value); } catch (e) { skipped.push(`${label}: ${(e as Error).message}`); continue; }
    const cat = categorize(leaf.type, path, value);
    if (cat === null) { skipped.push(`${label}: ${leaf.type ? `type "${leaf.type}" isn't supported` : "couldn't tell what kind of token this is"}`); continue; }
    if (cat === "fontFamily") {
      const f = family(value);
      if (!f) { skipped.push(`${label}: unreadable font family`); continue; }
      (tokens.type ??= {}).families = { ...tokens.type.families, [slug(path.join("-")) || "font"]: f };
      continue;
    }
    if (cat === "typography") {
      if (!isObj(value)) { skipped.push(`${label}: unreadable typography value`); continue; }
      const fam = family(value.fontFamily);
      const famKey = fam ? slug(fam.split(",")[0].replace(/["']/g, "")) || "font" : undefined;
      const t = (tokens.type ??= {});
      if (fam && famKey) t.families = { ...t.families, [famKey]: t.families?.[famKey] ?? fam };
      const groupName = famKey ? `Imported ${famKey}` : "Imported";
      const group = ((t.groups ??= []).find((g) => g.name === groupName)) ?? (t.groups.push({ name: groupName, family: famKey, styles: [] }), t.groups[t.groups.length - 1]);
      const num = (x: unknown) => (typeof x === "number" || typeof x === "string" ? x : undefined);
      group.styles.push({ name: uniqueName(path), fontSize: dim(value.fontSize), lineHeight: num(value.lineHeight), letterSpacing: num(dim(value.letterSpacing)), fontWeight: num(value.fontWeight) });
      continue;
    }
    const str = cat === "color" ? color(value) : cat === "shadow" ? shadow(value) : dim(value);
    if (!str || str.length > 500) { skipped.push(`${label}: unreadable ${cat} value`); continue; }
    const tok: Tok = { name: uniqueName(path), value: str };
    if (leaf.description && typeof leaf.description === "string") tok.usage = leaf.description.slice(0, 2000);
    (tokens[cat] ??= { tokens: [] }).tokens.push(tok);
  }
  return { tokens, skipped };
}

function fromCss(text: string): { tokens: ImportedTokens; skipped: string[] } {
  const leaves: Leaf[] = [];
  const re = /--([A-Za-z0-9_-]+)\s*:\s*([^;}]+)/g;
  for (const m of text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(re)) {
    const name = m[1], value = m[2].trim();
    // Sizes, weights and timings first (unsupported), then any other --font… is a family stack.
    const type = /font-?(size|weight)|line-?height|letter-?spacing|duration|easing|z-?index|opacity/i.test(name) ? name : /^font(-|$)|font-?family/i.test(name) ? "fontFamily" : undefined;
    leaves.push({ path: [name], value, type });
  }
  // var(--x) becomes {x} so the shared resolver follows it.
  for (const l of leaves) if (typeof l.value === "string") l.value = l.value.replace(/var\(--([A-Za-z0-9_-]+)\)/g, "{$1}");
  // CSS names are already flat: categorise on the name words rather than JSON paths.
  return build(leaves.map((l) => ({ ...l, path: [l.path[0]] })), false);
}

/** How many tokens, font families and text styles a token document holds. */
export const countTokens = (t: ImportedTokens) => CATS.reduce((n, c) => n + (t[c]?.tokens.length ?? 0), 0)
  + Object.keys(t.type?.families ?? {}).length + (t.type?.groups ?? []).reduce((n, g) => n + g.styles.length, 0);

/** Reads a token file of any supported format. Throws an Error with a message fit to show the person. */
export function importTokens(text: string, fileName = ""): TokenImport {
  const trimmed = text.replace(/^﻿/, "").trim();
  if (!trimmed) throw new Error("The file is empty.");
  if (/\.css$/i.test(fileName) || !/^[{[]/.test(trimmed)) {
    const { tokens, skipped } = fromCss(trimmed);
    if (countTokens(tokens) === 0) throw new Error(skipped.length ? "None of the CSS variables could be used as tokens." : "No CSS variables (--name: value) were found.");
    return finish("css", tokens, skipped);
  }
  let json: unknown;
  try { json = JSON.parse(trimmed); } catch { throw new Error("The file isn't valid JSON or CSS."); }
  if (!isObj(json)) throw new Error("Expected a JSON object of tokens.");

  // Composa's own tokens.json: category objects holding arrays.
  if (CATS.some((c) => isObj(json[c]) && Array.isArray(json[c].tokens)) || (isObj(json.type) && Array.isArray(json.type.groups))) {
    const parsed = TokenDocumentSchema.safeParse(json);
    if (!parsed.success) throw new Error(`This looks like a Composa tokens.json but it isn't valid: ${parsed.error.issues[0]?.message ?? "unknown problem"}.`);
    const doc = json as ImportedTokens;
    const tokens: ImportedTokens = {};
    for (const c of CATS) if (doc[c]) tokens[c] = { tokens: doc[c]!.tokens };
    if (doc.type) tokens.type = { fonts: doc.type.fonts, families: doc.type.families, groups: doc.type.groups };
    return { format: "composa", tokens, count: countTokens(tokens), skipped: [] };
  }

  const dollar = JSON.stringify(json).includes('"$value"');
  const leaves = collectLeaves(json, dollar);
  if (leaves.length === 0) throw new Error("No tokens were found. Supported: W3C/DTCG ($value), Tokens Studio and Style Dictionary (value), or CSS variables.");
  const studioTypes = /^(borderRadius|boxShadow|spacing|sizing|fontFamilies|fontSizes|fontWeights|lineHeights|letterSpacing|typography|opacity|borderWidth)$/;
  const studio = !dollar && ("$themes" in json || "$metadata" in json || leaves.some((l) => l.type && studioTypes.test(l.type)));
  // Tokens Studio files with several sets nest every token under its set name; references leave it out.
  const sets = studio && isObj(json.$metadata) && Array.isArray(json.$metadata.tokenSetOrder);
  const { tokens, skipped } = build(leaves, sets);
  if (countTokens(tokens) === 0) throw new Error("None of the tokens in the file could be used: Composa keeps colours, spacing, radius, shadows and typography.");
  return finish(dollar ? "dtcg" : studio ? "tokens-studio" : "style-dictionary", tokens, skipped);
}

function finish(format: TokenFormat, tokens: ImportedTokens, skipped: string[]): TokenImport {
  const parsed = TokenDocumentSchema.safeParse(tokens);
  if (!parsed.success) throw new Error(`The converted tokens aren't valid: ${parsed.error.issues[0]?.message ?? "unknown problem"}.`);
  return { format, tokens, count: countTokens(tokens), skipped: skipped.length > MAX_SKIPPED_SHOWN ? [...skipped.slice(0, MAX_SKIPPED_SHOWN), `…and ${skipped.length - MAX_SKIPPED_SHOWN} more`] : skipped };
}

/**
 * Each kind the file has (colours, spacing, radius, shadows, text styles) replaces that kind in the document.
 * Kinds the file lacks stay, as do the name, version, colour themes, loaded fonts and meta.
 */
export function replaceTokens(current: Doc, incoming: ImportedTokens): Doc {
  const out: Doc = structuredClone(current);
  for (const c of CATS) if (incoming[c]) out[c] = { ...(isObj(out[c]) ? out[c] : {}), tokens: incoming[c]!.tokens };
  if (incoming.type) {
    const type = isObj(out.type) ? out.type : {};
    out.type = { ...type, families: incoming.type.families ?? {}, groups: incoming.type.groups ?? [], ...(incoming.type.fonts ? { fonts: incoming.type.fonts } : {}) };
  }
  return out;
}

/**
 * Adds new tokens and updates same-named ones; nothing is removed. A name already used in another category is
 * renamed with a suffix, since Composa names are unique across categories.
 */
export function mergeTokens(current: Doc, incoming: ImportedTokens): Doc {
  const out: Doc = structuredClone(current);
  // Composa names are unique across token categories and text styles, so track who owns each name.
  const owner = new Map<string, Cat | "type">();
  for (const c of CATS) for (const t of ((out[c] as { tokens?: Tok[] } | undefined)?.tokens ?? [])) owner.set(t.name, c);
  for (const g of ((out.type as ImportedTokens["type"])?.groups ?? [])) for (const st of g.styles) owner.set(st.name, "type");
  const free = (base: string) => { let i = 2; while (owner.has(`${base}-${i}`)) i++; return `${base}-${i}`; };
  for (const c of CATS) {
    for (const t of incoming[c]?.tokens ?? []) {
      const list = ((out[c] ??= { tokens: [] }) as { tokens: Tok[] }).tokens ??= [];
      let name = t.name;
      if (owner.has(name) && owner.get(name) !== c) name = free(t.name);
      const existing = list.find((x) => x.name === name);
      if (existing) { existing.value = t.value; if (t.usage) existing.usage = t.usage; }
      else { list.push({ ...t, name }); owner.set(name, c); }
    }
  }
  if (incoming.type) {
    const type = (out.type ??= {}) as NonNullable<ImportedTokens["type"]>;
    type.families = { ...type.families, ...incoming.type.families };
    for (const g of incoming.type.groups ?? []) {
      const groups = (type.groups ??= []);
      const target = groups.find((x) => x.name === g.name);
      const into = target ?? (groups.push({ ...g, styles: [] }), groups[groups.length - 1]);
      for (const s of g.styles) {
        const i = into.styles.findIndex((x) => x.name === s.name);
        if (i >= 0) { into.styles[i] = { ...into.styles[i], ...s }; continue; }
        const name = owner.has(s.name) ? free(s.name) : s.name; // taken by a token or a style in another group
        into.styles.push({ ...s, name }); owner.set(name, "type");
      }
    }
  }
  return out;
}
