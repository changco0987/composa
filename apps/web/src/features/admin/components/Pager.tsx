import { useEffect } from "react";
import { Button, Select } from "../../../shared/ui.tsx";

export const PAGE_SIZES = [20, 50, 100];

/** The page buttons to show: first, last, and the current page with one neighbour each side; gaps become "…". */
export function pageList(page: number, pages: number): (number | "…")[] {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const out: (number | "…")[] = [];
  let last = 0;
  for (const n of [...keep].sort((a, b) => a - b)) {
    if (n - last === 2) out.push(n - 1); // a gap of one page: show it instead of "…"
    else if (n - last > 2) out.push("…");
    out.push(n);
    last = n;
  }
  return out;
}

/**
 * "Showing 21–40 of 134", page size, and numbered pages. Always shown, so the totals are visible even on one page.
 * `shown` is the page the server answered with (what's on screen while the next one loads); `page` and `pageSize` are the choice.
 */
export function Pager({ label, shown, page, pageSize, onPage, onPageSize }: {
  label: string; shown: { page: number; pageSize: number; total: number }; page: number; pageSize: number; onPage: (p: number) => void; onPageSize: (s: number) => void;
}) {
  const total = shown.total;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  // After a delete or a filter change the page can be past the end: go to the last one.
  useEffect(() => { if (page > pages) onPage(pages); }, [page, pages, onPage]);
  const from = total === 0 ? 0 : (shown.page - 1) * shown.pageSize + 1;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      <span className="text-neutral-600" aria-live="polite">{total === 0 ? "Nothing to show" : `Showing ${from}–${Math.min(shown.page * shown.pageSize, total)} of ${total}`}</span>
      <label className="flex items-center gap-2 text-neutral-600">
        Per page
        <Select className="h-9 w-20" value={pageSize} onChange={(e) => { onPageSize(Number(e.target.value)); onPage(1); }}>
          {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
      </label>
      {pages > 1 && (
        <nav aria-label={`${label} pages`} className="ml-auto flex flex-wrap items-center gap-1">
          <Button disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
          {pageList(page, pages).map((n, i) => n === "…"
            ? <span key={`gap-${i}`} className="px-1 text-neutral-500" aria-hidden>…</span>
            : <Button key={n} variant={n === page ? "primary" : undefined} aria-current={n === page ? "page" : undefined}
                aria-label={`Page ${n}`} onClick={() => onPage(n)}>{n}</Button>)}
          <Button disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
        </nav>
      )}
    </div>
  );
}
