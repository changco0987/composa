import { z } from "zod";

export const TOKEN_NAME_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
export const MAX_DOC_BYTES = 512 * 1024;

const name = z.string().regex(TOKEN_NAME_RE, "Name must be lowercase letters, digits and dashes (max 100)");
const token = z.looseObject({ name, value: z.string().max(500), usage: z.string().max(2000).optional() });
const tokenGroup = z.looseObject({ tokens: z.array(token) });

const typeStyle = z.looseObject({
  name,
  fontSize: z.string().max(500).optional(),
  lineHeight: z.union([z.string(), z.number()]).optional(),
  letterSpacing: z.union([z.string(), z.number()]).optional(),
  fontWeight: z.union([z.string(), z.number()]).optional(),
  usage: z.string().max(2000).optional(),
});

export const TokenDocumentSchema = z
  .looseObject({
    name: z.string().optional(),
    version: z.number().optional(),
    color: z.looseObject({ themes: z.array(z.looseObject({ id: z.string(), name: z.string() })).optional(), tokens: z.array(token) }).optional(),
    type: z
      .looseObject({
        fonts: z.array(z.unknown()).optional(),
        families: z.record(z.string(), z.string()).optional(),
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
      if (seen.has(n)) ctx.addIssue({ code: "custom", path, message: `Duplicate token name "${n}"` });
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

export function emptyTokenDocument(name: string): TokenDocument {
  return {
    name, version: 1,
    color: { themes: [{ id: "light", name: "Light" }], tokens: [] },
    type: { fonts: [], families: {}, groups: [] },
    spacing: { tokens: [] }, radius: { tokens: [] }, shadow: { tokens: [] },
  };
}
