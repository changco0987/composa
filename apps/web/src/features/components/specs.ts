/** Build specs for a rendered component: each element's measurements, matched back to the design system's tokens. */

export type SpecKind = "color" | "length" | "radius" | "spacing" | "shadow" | "text";
/** A token as the browser resolved it: `value` is computed (rgb(…), px), so it compares equal to an element's computed style. */
export interface ResolvedToken { name: string; kind: "color" | "spacing" | "radius" | "shadow" | "text"; value: string }
export interface Spec { label: string; value: string; token?: string; checkToken: boolean }
export interface ElementSpec { label: string; depth: number; specs: Spec[] }

const norm = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();

/** Which token kinds a property's value is matched against, in order of preference. */
const KINDS: Record<SpecKind, ResolvedToken["kind"][]> = {
  color: ["color"], spacing: ["spacing"], radius: ["radius", "spacing"], shadow: ["shadow"], text: ["text"], length: [],
};

export function tokenMatcher(tokens: ResolvedToken[]) {
  const index = new Map<string, ResolvedToken[]>();
  for (const t of tokens) { const k = norm(t.value); index.set(k, [...(index.get(k) ?? []), t]); }
  return (kind: SpecKind, value: string): string | undefined => {
    const hits = index.get(norm(value)) ?? [];
    // Several tokens can share a value (white as both color-on-dark and color-body-on-dark): name them all.
    for (const k of KINDS[kind]) { const names = hits.filter((h) => h.kind === k).map((h) => h.name); if (names.length) return names.join(" / "); }
    return undefined;
  };
}

/** "8px 8px 8px 8px" → "8px", "4px 8px 4px 8px" → "4px 8px" (CSS shorthand order: top right bottom left). */
export function shorthand(t: string, r: string, b: string, l: string): string {
  if (t === r && r === b && b === l) return t;
  if (t === b && r === l) return `${t} ${r}`;
  if (r === l) return `${t} ${r} ${b}`;
  return `${t} ${r} ${b} ${l}`;
}

const px = (v: string) => `${Math.round(parseFloat(v) * 100) / 100}px`;
const isZero = (v: string) => v === "" || /^0(px)?$/.test(v) || v.split(" ").every((p) => /^0(px)?$/.test(p));
// Zero alpha in any syntax: rgba(0, 0, 0, 0), rgb(0 0 0 / 0), oklch(0.5 0.1 20 / 0).
const transparent = (c: string) => c === "transparent" || /[,/]\s*0(\.0+)?%?\s*\)$/.test(c);

/** The subset of CSSStyleDeclaration this reads; a plain object in tests. */
export type Computed = Pick<CSSStyleDeclaration,
  "display" | "paddingTop" | "paddingRight" | "paddingBottom" | "paddingLeft" | "rowGap" | "columnGap"
  | "borderTopLeftRadius" | "borderTopRightRadius" | "borderBottomRightRadius" | "borderBottomLeftRadius"
  | "borderTopWidth" | "borderTopStyle" | "borderTopColor" | "backgroundColor" | "color" | "boxShadow"
  | "fontSize" | "fontWeight" | "lineHeight" | "fontFamily">;

/** The specs worth showing for one element. `hasText`: the element has its own text, so its font and colour matter. */
export function describe(s: Computed, size: { width: number; height: number }, hasText: boolean, match: ReturnType<typeof tokenMatcher>): Spec[] {
  const out: Spec[] = [];
  const add = (label: string, kind: SpecKind, value: string, matchValue = value) => {
    const token = match(kind, matchValue);
    out.push({ label, value, token, checkToken: kind !== "length" });
  };
  add("Size", "length", `${Math.round(size.width)} × ${Math.round(size.height)}`);
  const pad = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft];
  if (!isZero(pad.join(" "))) {
    const sh = shorthand(...(pad as [string, string, string, string]));
    // One token per side: "8px 16px" shows as "space-2 space-4", with "–" for a side that matches none.
    const names = sh.split(" ").map((p) => match("spacing", p));
    out.push({ label: "Padding", value: sh, token: names.some(Boolean) ? names.map((n) => n ?? "–").join(" ") : undefined, checkToken: true });
  }
  if (/flex|grid/.test(s.display)) {
    const gap = s.rowGap === s.columnGap ? s.rowGap : `${s.rowGap} ${s.columnGap}`;
    if (gap !== "normal" && !isZero(gap)) add("Gap", "spacing", gap);
  }
  const radius = shorthand(s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius);
  if (!isZero(radius)) add("Radius", "radius", radius);
  if (!isZero(s.borderTopWidth) && s.borderTopStyle !== "none") {
    const border = `${px(s.borderTopWidth)} ${s.borderTopStyle}`;
    // A transparent border only reserves space, so there's no colour token to look for.
    if (transparent(s.borderTopColor)) out.push({ label: "Border", value: `${border} transparent`, checkToken: false });
    else add("Border", "color", `${border} ${s.borderTopColor}`, s.borderTopColor);
  }
  if (!transparent(s.backgroundColor)) add("Background", "color", s.backgroundColor);
  if (s.boxShadow && s.boxShadow !== "none") add("Shadow", "shadow", s.boxShadow);
  if (hasText) {
    add("Text colour", "color", s.color);
    add("Font size", "text", s.fontSize);
    out.push({ label: "Font", value: `${s.fontWeight} · line height ${s.lineHeight} · ${s.fontFamily.split(",")[0].replace(/["']/g, "")}`, checkToken: false });
  }
  return out;
}

/** "button.btn.btn--primary", at most three classes. */
export function elementLabel(tag: string, classes: string[]): string {
  return tag.toLowerCase() + classes.slice(0, 3).map((c) => `.${c}`).join("") + (classes.length > 3 ? "…" : "");
}
