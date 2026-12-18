import type { CssVariable } from "@composa/schemas";

/** What the code editor can suggest for one editor: the design system's CSS variables and shared-style class names. */
export interface EditorHints { variables?: CssVariable[]; classes?: string[] }

// Monaco's completion providers are global per language; each editor registers its hints under its model URI.
export const hintsByModel = new Map<string, EditorHints>();

/** Class names defined in a stylesheet (".btn-primary", ".card:hover" → btn-primary, card), unique and in order. */
export function classNamesIn(css: string): string[] {
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  // Only selectors (text before a "{"), so values like "1.5rem" don't count as classes.
  const selectors = noComments.match(/[^{}]+(?=\{)/g) ?? [];
  const names = selectors.flatMap((s) => [...s.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]));
  return [...new Set(names)];
}

/** What to suggest at the cursor, from the text of the line before it. */
export function hintContext(before: string, language: string): { kind: "variable"; typed: string } | { kind: "class"; typed: string } | null {
  const v = /(?:var\(\s*|^|[\s:;{(,])(--[\w-]*|-)$/.exec(before);
  if (v && (language === "css" || /style\s*=\s*["'][^"']*$/.test(before) || /var\(\s*-*[\w-]*$/.test(before))) return { kind: "variable", typed: v[1] };
  if (language === "html") {
    const c = /class\s*=\s*["']([^"']*)$/.exec(before);
    if (c) return { kind: "class", typed: c[1].split(/\s+/).pop() ?? "" };
  }
  return null;
}
