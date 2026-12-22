import type { TokenDocument } from "./tokens.ts";

export type CssVariableKind = "color" | "spacing" | "radius" | "shadow" | "font" | "text";
export interface CssVariable { name: string; value: string; kind: CssVariableKind }

/** Every CSS custom property the token document defines, as written by tokensToCss (names include the leading --). */
export function cssVariables(doc: TokenDocument): CssVariable[] {
  const out: CssVariable[] = [];
  for (const cat of ["color", "spacing", "radius", "shadow"] as const)
    for (const t of doc[cat]?.tokens ?? []) out.push({ name: `--${t.name}`, value: t.value, kind: cat });
  for (const [k, v] of Object.entries(doc.type?.families ?? {})) out.push({ name: `--font-${k}`, value: v, kind: "font" });
  for (const g of doc.type?.groups ?? [])
    for (const s of g.styles) {
      if (s.fontSize != null) out.push({ name: `--text-${s.name}`, value: String(s.fontSize), kind: "text" });
      if (s.lineHeight != null) out.push({ name: `--text-${s.name}--line-height`, value: String(s.lineHeight), kind: "text" });
      if (s.letterSpacing != null) out.push({ name: `--text-${s.name}--letter-spacing`, value: String(s.letterSpacing), kind: "text" });
      if (s.fontWeight != null) out.push({ name: `--text-${s.name}--font-weight`, value: String(s.fontWeight), kind: "text" });
    }
  return out;
}

// Values are written as is. The API refuses these characters, but releases published before that check still exist:
// skip anything that could end the declaration or rule, so an export can't inject rules or @import.
export const breaksCss = (s: string) => /[;{}<>@\u0000-\u001f\u007f]|\\$/.test(s);
const declarations = (doc: TokenDocument) =>
  cssVariables(doc).filter((v) => !breaksCss(v.name) && !breaksCss(v.value)).map((v) => `${v.name}: ${v.value};`);

export function tokensToCss(doc: TokenDocument, selector = ":root"): string {
  return `${selector} {\n${declarations(doc).map((d) => `  ${d}`).join("\n")}\n}\n`;
}

export function toTailwindTheme(doc: TokenDocument): string {
  return `@import "tailwindcss";\n@theme {\n${declarations(doc).map((d) => `  ${d}`).join("\n")}\n}\n`;
}
