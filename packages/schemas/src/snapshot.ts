import type { TokenDocument } from "./tokens.ts";

export interface SnapshotComponent { name: string; group: string; subtitle?: string | null; height: number; readme: string; previewHtml: string }
export interface SnapshotDoc { slug: string; title: string; markdown: string; order: number }
export interface SnapshotAsset { group: string; fileName: string; contentType: string; size: number; sha256: string }
export interface Snapshot {
  format: number; name: string; description: string;
  tokens: TokenDocument; styles: string;
  components: SnapshotComponent[]; docs: SnapshotDoc[]; assets: SnapshotAsset[];
}

export interface Diff { added: string[]; removed: string[]; changed: string[] }
export interface SnapshotDiff { tokens: Diff; components: Diff; docs: Diff }

function diffMaps(a: Map<string, unknown>, b: Map<string, unknown>): Diff {
  const d: Diff = { added: [], removed: [], changed: [] };
  for (const [k, v] of b) {
    if (!a.has(k)) d.added.push(k);
    else if (JSON.stringify(a.get(k)) !== JSON.stringify(v)) d.changed.push(k);
  }
  for (const k of a.keys()) if (!b.has(k)) d.removed.push(k);
  return d;
}

export function flattenTokens(doc: TokenDocument): Map<string, unknown> {
  const m = new Map<string, unknown>();
  for (const cat of ["color", "spacing", "radius", "shadow"] as const)
    for (const t of doc[cat]?.tokens ?? []) m.set(t.name, t);
  for (const [k, v] of Object.entries(doc.type?.families ?? {})) m.set(`font-${k}`, v);
  for (const g of doc.type?.groups ?? []) for (const s of g.styles) m.set(s.name, s);
  return m;
}

const byKey = <T,>(xs: T[], key: (x: T) => string) => new Map(xs.map((x) => [key(x), x]));

/** Compares tokens by name, components by name, docs by slug. */
export function diffSnapshots(a: Snapshot, b: Snapshot): SnapshotDiff {
  return {
    tokens: diffMaps(flattenTokens(a.tokens), flattenTokens(b.tokens)),
    components: diffMaps(byKey(a.components, (c) => c.name), byKey(b.components, (c) => c.name)),
    docs: diffMaps(byKey(a.docs, (d) => d.slug), byKey(b.docs, (d) => d.slug)),
  };
}
