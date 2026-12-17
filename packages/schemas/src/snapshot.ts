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
export interface SnapshotDiff { details: Diff; tokens: Diff; components: Diff; styles: Diff; docs: Diff; assets: Diff }
export const DIFF_SECTIONS = [["details", "Details"], ["tokens", "Tokens"], ["components", "Components"], ["styles", "Shared styles"], ["docs", "Docs"], ["assets", "Assets"]] as const;

/** JSON with object keys sorted: stored releases come back from MySQL's json column with keys reordered. */
const canonical = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))) : x);

function diffMaps(a: Map<string, unknown>, b: Map<string, unknown>): Diff {
  const d: Diff = { added: [], removed: [], changed: [] };
  for (const [k, v] of b) {
    if (!a.has(k)) d.added.push(k);
    else if (canonical(a.get(k)) !== canonical(v)) d.changed.push(k);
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

/** Compares tokens by name, components by name, docs by slug, assets by group/file name (content by hash). */
export function diffSnapshots(a: Snapshot, b: Snapshot): SnapshotDiff {
  return {
    details: diffMaps(new Map([["Name", a.name], ["Description", a.description]]), new Map([["Name", b.name], ["Description", b.description]])),
    tokens: diffMaps(flattenTokens(a.tokens), flattenTokens(b.tokens)),
    components: diffMaps(byKey(a.components, (c) => c.name), byKey(b.components, (c) => c.name)),
    styles: diffMaps(new Map([["Shared CSS", a.styles ?? ""]]), new Map([["Shared CSS", b.styles ?? ""]])),
    docs: diffMaps(byKey(a.docs, (d) => d.slug), byKey(b.docs, (d) => d.slug)),
    assets: diffMaps(byKey(a.assets ?? [], (x) => `${x.group}/${x.fileName}`), byKey(b.assets ?? [], (x) => `${x.group}/${x.fileName}`)),
  };
}

export const countChanges = (d: SnapshotDiff) => DIFF_SECTIONS.reduce((n, [k]) => n + d[k].added.length + d[k].removed.length + d[k].changed.length, 0);

/** Plain-text change list for release notes, e.g. "Tokens: added color-new; changed color-primary". */
// Keeps generated release notes well under their 5000-character limit, even after a big import.
const names = (xs: string[], max = 15) => xs.length > max ? `${xs.slice(0, max).join(", ")} and ${xs.length - max} more` : xs.join(", ");

export function summarizeDiff(d: SnapshotDiff): string {
  const lines: string[] = [];
  for (const [k, label] of DIFF_SECTIONS) {
    const parts = (["added", "changed", "removed"] as const).filter((kind) => d[k][kind].length).map((kind) => `${kind} ${names(d[k][kind])}`);
    if (parts.length) lines.push(`- ${label}: ${parts.join("; ")}`);
  }
  return lines.join("\n");
}
