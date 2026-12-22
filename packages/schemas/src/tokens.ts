import { z } from "zod";
import { breaksCss } from "./css.ts";

export const TOKEN_NAME_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
export const MAX_DOC_BYTES = 512 * 1024;

const name = z.string()
  .min(1, { error: "Name is required", abort: true })
  .regex(TOKEN_NAME_RE, "Use lowercase letters, numbers and dashes, like space-4 (up to 100 characters)");
const text = (max: number) => z.string().max(max, `Must be at most ${max} characters`);
// Same rule as the API: these are written into CSS as is.
const cssValue = text(500).refine((s) => !breaksCss(s), "Can't contain ; { } < > @, line breaks or end with \\");
const cssOrNumber = z.union([cssValue, z.number()]);
const token = z.looseObject({ name, value: cssValue, usage: text(2000).optional() });
const tokenGroup = z.looseObject({ tokens: z.array(token) });

const typeStyle = z.looseObject({
  name,
  fontSize: cssValue.optional(),
  lineHeight: cssOrNumber.optional(),
  letterSpacing: cssOrNumber.optional(),
  fontWeight: cssOrNumber.optional(),
  usage: text(2000).optional(),
});

export const TokenDocumentSchema = z
  .looseObject({
    name: z.string().optional(),
    version: z.number().optional(),
    color: z.looseObject({ themes: z.array(z.looseObject({ id: z.string(), name: z.string() })).optional(), tokens: z.array(token) }).optional(),
    type: z
      .looseObject({
        fonts: z.array(z.unknown()).optional(),
        families: z.record(z.string(), cssValue).optional(),
        groups: z.array(z.looseObject({ name: z.string(), family: z.string().optional(), styles: z.array(typeStyle) })).optional(),
      })
      .optional(),
    spacing: tokenGroup.optional(),
    radius: tokenGroup.optional(),
    shadow: tokenGroup.optional(),
    meta: z.unknown().optional(),
  })
  .superRefine((doc, ctx) => {
    const seen = new Set<string>();
    const check = (n: string, path: (string | number)[]) => {
      if (seen.has(n)) ctx.addIssue({ code: "custom", path, message: `"${n}" is already used by another token. Names must be unique` });
      seen.add(n);
    };
    for (const cat of ["color", "spacing", "radius", "shadow"] as const)
      doc[cat]?.tokens.forEach((t, i) => check(t.name, [cat, "tokens", i, "name"]));
    doc.type?.groups?.forEach((g, gi) => g.styles.forEach((s, si) => check(s.name, ["type", "groups", gi, "styles", si, "name"])));
  });

export type TokenDocument = z.infer<typeof TokenDocumentSchema>;
export type Token = z.infer<typeof token>;
export type TypeStyle = z.infer<typeof typeStyle>;

export interface ValidationIssue { path: string; message: string }

/** Validates an unknown value (already-parsed JSON). Returns the issues, empty when valid. */
export function validateTokenDocument(value: unknown): ValidationIssue[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [{ path: "", message: "Document must be a JSON object" }];
  if (JSON.stringify(value).length > MAX_DOC_BYTES) return [{ path: "", message: "Document exceeds 512 KB" }];
  const r = TokenDocumentSchema.safeParse(value);
  return r.success ? [] : r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

const SECTION: Record<string, string> = { color: "Color", spacing: "Spacing", radius: "Radius", shadow: "Shadow" };
const FIELD: Record<string, string> = {
  name: "Name", value: "Value", usage: "Usage", family: "Font family",
  fontSize: "Font size", lineHeight: "Line height", letterSpacing: "Letter spacing", fontWeight: "Font weight",
};

/** Plain-language location of an issue, e.g. "spacing.tokens.0.name" → `Spacing token 1 ("space-x") – Name`. */
export function describeIssuePath(path: string, doc: unknown): string {
  const p = path.split(".");
  const d = doc as TokenDocument;
  const named = (label: string, n: unknown) => (typeof n === "string" && n ? `${label} ("${n}")` : label);
  const field = (f?: string) => (f ? ` – ${FIELD[f] ?? f}` : "");
  if (SECTION[p[0]] && p[1] === "tokens" && p[2] !== undefined) {
    const i = Number(p[2]);
    return named(`${SECTION[p[0]]} token ${i + 1}`, d?.[p[0] as "color"]?.tokens?.[i]?.name) + field(p[3]);
  }
  if (p[0] === "type" && p[1] === "groups" && p[2] !== undefined) {
    const g = Number(p[2]);
    const group = named(`Typography group ${g + 1}`, d?.type?.groups?.[g]?.name);
    if (p[3] === "styles" && p[4] !== undefined) {
      const s = Number(p[4]);
      return `${group}, ${named(`style ${s + 1}`, d?.type?.groups?.[g]?.styles?.[s]?.name)}${field(p[5])}`;
    }
    return group + field(p[3]);
  }
  return path;
}

export function emptyTokenDocument(name: string): TokenDocument {
  return {
    name, version: 1,
    color: { themes: [{ id: "light", name: "Light" }], tokens: [] },
    type: { fonts: [], families: {}, groups: [] },
    spacing: { tokens: [] }, radius: { tokens: [] }, shadow: { tokens: [] },
  };
}
