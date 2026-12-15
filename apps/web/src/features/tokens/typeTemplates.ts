import type { TokenDocument, TypeStyle } from "@composa/schemas";

// System font stacks only: the app's CSP blocks web-font downloads.
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

const st = (name: string, fontSize: string, lineHeight: string | number, fontWeight: number, letterSpacing?: string): TypeStyle =>
  ({ name, fontSize, lineHeight, fontWeight, ...(letterSpacing ? { letterSpacing } : {}) });

export interface TypeTemplate { id: string; label: string; families: Record<string, string>; groups: { name: string; family: string; styles: TypeStyle[] }[] }

export const TYPE_TEMPLATES: TypeTemplate[] = [
  {
    id: "basic", label: "Basic (headings + body)", families: { sans: SANS, mono: MONO },
    groups: [
      { name: "Headings", family: "sans", styles: [st("display", "48px", 1.1, 700, "-0.02em"), st("h1", "36px", 1.2, 700), st("h2", "30px", 1.25, 600), st("h3", "24px", 1.3, 600), st("h4", "20px", 1.4, 600)] },
      { name: "Body", family: "sans", styles: [st("body-lg", "18px", 1.6, 400), st("body", "16px", 1.5, 400), st("body-sm", "14px", 1.5, 400), st("caption", "12px", 1.4, 400)] },
      { name: "Code", family: "mono", styles: [st("code", "14px", 1.5, 400)] },
    ],
  },
  {
    id: "material3", label: "Material 3 type scale", families: { sans: SANS },
    groups: [
      { name: "Display", family: "sans", styles: [st("display-large", "57px", "64px", 400, "-0.25px"), st("display-medium", "45px", "52px", 400), st("display-small", "36px", "44px", 400)] },
      { name: "Headline", family: "sans", styles: [st("headline-large", "32px", "40px", 400), st("headline-medium", "28px", "36px", 400), st("headline-small", "24px", "32px", 400)] },
      { name: "Title", family: "sans", styles: [st("title-large", "22px", "28px", 400), st("title-medium", "16px", "24px", 500, "0.15px"), st("title-small", "14px", "20px", 500, "0.1px")] },
      { name: "Body", family: "sans", styles: [st("body-large", "16px", "24px", 400, "0.5px"), st("body-medium", "14px", "20px", 400, "0.25px"), st("body-small", "12px", "16px", 400, "0.4px")] },
      { name: "Label", family: "sans", styles: [st("label-large", "14px", "20px", 500, "0.1px"), st("label-medium", "12px", "16px", 500, "0.5px"), st("label-small", "11px", "16px", 500, "0.5px")] },
    ],
  },
  {
    id: "compact", label: "Compact UI (dense apps)", families: { sans: SANS, mono: MONO },
    groups: [
      { name: "Compact UI", family: "sans", styles: [st("ui-title", "20px", 1.3, 600), st("ui-heading", "16px", 1.4, 600), st("ui-body", "13px", 1.45, 400), st("ui-label", "12px", 1.3, 500), st("ui-caption", "11px", 1.3, 400)] },
      { name: "Compact code", family: "mono", styles: [st("ui-code", "12px", 1.45, 400)] },
    ],
  },
];

/** Adds the template's families (existing keys win) and groups; styles whose name is already used anywhere in the document are skipped. */
export function applyTypeTemplate(doc: TokenDocument, t: TypeTemplate): { added: number; skipped: number } {
  const used = new Set<string>();
  for (const cat of ["color", "spacing", "radius", "shadow"] as const) doc[cat]?.tokens.forEach((x) => used.add(x.name));
  doc.type?.groups?.forEach((g) => g.styles.forEach((s) => used.add(s.name)));
  const type = (doc.type ??= { fonts: [], families: {}, groups: [] });
  const families = (type.families ??= {});
  for (const [k, v] of Object.entries(t.families)) families[k] ??= v;
  let added = 0, skipped = 0;
  for (const g of t.groups) {
    const styles = g.styles.filter((s) => (used.has(s.name) ? (skipped++, false) : (used.add(s.name), added++, true)));
    if (styles.length) (type.groups ??= []).push({ name: g.name, family: g.family, styles: structuredClone(styles) });
  }
  return { added, skipped };
}
