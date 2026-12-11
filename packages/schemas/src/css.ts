import type { TokenDocument } from "./tokens.ts";

function declarations(doc: TokenDocument): string[] {
  const out: string[] = [];
  for (const cat of ["color", "spacing", "radius", "shadow"] as const)
    for (const t of doc[cat]?.tokens ?? []) out.push(`--${t.name}: ${t.value};`);
  for (const [k, v] of Object.entries(doc.type?.families ?? {})) out.push(`--font-${k}: ${v};`);
  for (const g of doc.type?.groups ?? [])
    for (const s of g.styles) {
      if (s.fontSize != null) out.push(`--text-${s.name}: ${s.fontSize};`);
      if (s.lineHeight != null) out.push(`--text-${s.name}--line-height: ${s.lineHeight};`);
      if (s.letterSpacing != null) out.push(`--text-${s.name}--letter-spacing: ${s.letterSpacing};`);
      if (s.fontWeight != null) out.push(`--text-${s.name}--font-weight: ${s.fontWeight};`);
    }
  return out;
}

export function tokensToCss(doc: TokenDocument, selector = ":root"): string {
  return `${selector} {\n${declarations(doc).map((d) => `  ${d}`).join("\n")}\n}\n`;
}

export function toTailwindTheme(doc: TokenDocument): string {
  return `@import "tailwindcss";\n@theme {\n${declarations(doc).map((d) => `  ${d}`).join("\n")}\n}\n`;
}
