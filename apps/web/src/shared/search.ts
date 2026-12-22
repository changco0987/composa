/** A result goes to `to`, or runs `run` (a command). */
export interface SearchItem { id: string; label: string; group: string; to?: string; run?: () => void; hint?: string; keywords?: string }

/**
 * Every word of the query must appear in the label (or keywords); ranked: label starts with the query,
 * then a word in the label starts with it, then anywhere. Ties keep the input order.
 */
export function searchItems(items: SearchItem[], query: string, perGroup = 6): SearchItem[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const scored: [SearchItem, number, number][] = [];
  items.forEach((item, i) => {
    const label = item.label.toLowerCase();
    const hay = `${label} ${(item.keywords ?? "").toLowerCase()}`;
    if (!words.every((w) => hay.includes(w))) return;
    const score = !q ? 3 : label.startsWith(q) ? 0 : new RegExp(`(^|[\\s\\-_./])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(label) ? 1 : label.includes(q) ? 2 : 3;
    scored.push([item, score, i]);
  });
  scored.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
  const count = new Map<string, number>();
  const out: SearchItem[] = [];
  for (const [item] of scored) {
    const n = count.get(item.group) ?? 0;
    if (n < perGroup) { out.push(item); count.set(item.group, n + 1); }
  }
  // Grouped for display, groups in order of their best match.
  const order = [...new Set(out.map((i) => i.group))];
  return order.flatMap((g) => out.filter((i) => i.group === g));
}
