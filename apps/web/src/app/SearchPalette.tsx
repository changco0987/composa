import { api, type DesignSystemSummary } from "@composa/api-client";
import type { Snapshot, TokenDocument } from "@composa/schemas";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useLogout } from "../features/auth/index.ts";
import { useEffect, useId, useMemo, useState } from "react";
import { useMatch, useNavigate } from "react-router";
import { k } from "../shared/api/keys.ts";
import { handleMutationError } from "../shared/errors.ts";
import { scrollToTop } from "../shared/ScrollToTop.tsx";
import { setThemePref } from "../shared/theme.ts";
import { toast } from "../shared/toast.tsx";
import { searchItems, type SearchItem } from "../shared/search.ts";
import { Button, Modal } from "../shared/ui.tsx";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const SCOPES = ["mine", "shared", "public", "archived"] as const;
const SCOPE_HINT = { mine: "Yours", shared: "Shared with you", public: "Public", archived: "Archived" } as const;

const APP_PAGES: SearchItem[] = [
  { id: "p-home", label: "Design systems", group: "Pages", to: "/", keywords: "home projects list" },
  { id: "p-account", label: "Account settings", group: "Pages", to: "/account/settings", keywords: "profile name email password picture avatar theme dark motion sessions passkey two-factor 2fa security" },
  { id: "p-keys", label: "API keys", group: "Pages", to: "/account/api-keys", keywords: "mcp ai assistant token" },
];

/** Names of every token and text style in a token document, for search. */
function tokenNames(doc: TokenDocument | undefined): { name: string; kind: string }[] {
  if (!doc) return [];
  const d = doc as unknown as Record<string, { tokens?: { name: string }[]; groups?: { styles: { name: string }[] }[] } | undefined>;
  const out: { name: string; kind: string }[] = [];
  for (const [cat, kind] of [["color", "Colour"], ["spacing", "Spacing"], ["radius", "Radius"], ["shadow", "Shadow"]] as const)
    for (const t of d[cat]?.tokens ?? []) out.push({ name: t.name, kind });
  for (const g of d.type?.groups ?? []) for (const s of g.styles) out.push({ name: s.name, kind: "Text style" });
  return out;
}

/** What's searchable inside the open design system: its sections, components, docs and tokens (draft for editors, latest release otherwise). */
function useDesignSystemItems(id: string | undefined, enabled: boolean): SearchItem[] {
  const ds = useQuery({ queryKey: k.ds(id ?? ""), queryFn: () => api.designSystems.get(id!), enabled: enabled && !!id }).data;
  const editor = ds?.myRole === "owner" || ds?.myRole === "editor";
  const n = ds?.latestRelease ?? 0;
  const on = enabled && !!ds;
  const comps = useQuery({ queryKey: [...k.draft(id ?? ""), "components"], queryFn: () => api.draft.components(id!), enabled: on && editor }).data;
  const docs = useQuery({ queryKey: [...k.draft(id ?? ""), "docs"], queryFn: () => api.draft.docs(id!), enabled: on && editor }).data;
  const tokens = useQuery({ queryKey: [...k.draft(id ?? ""), "tokens"], queryFn: () => api.draft.tokens(id!), enabled: on && editor }).data;
  const release = useQuery({ queryKey: k.release(id ?? "", n), queryFn: () => api.releases.get(id!, n), enabled: on && !editor && n > 0, staleTime: Infinity }).data;
  return useMemo(() => {
    if (!id || !ds) return [];
    const base = `/ds/${id}`;
    const items: SearchItem[] = [];
    const page = (label: string, path: string, keywords = "") => items.push({ id: `s-${path}`, label, group: ds.name, to: `${base}/${path}`, keywords });
    if (editor) {
      page("Tokens", "tokens", "colours colors spacing radius shadows typography import");
      page("Components", "components");
      page("Shared styles", "components/styles", "css");
      page("Docs", "docs", "documentation pages markdown");
      page("Assets", "assets", "images logos icons upload");
      page("Releases", "releases", "versions publish restore history");
      page("Compare versions", "compare", "diff changes");
      if (ds.myRole === "owner") page("Sharing", "sharing", "members invite visibility public");
      else page("People", "people", "members");
      page("Settings", "settings", "rename description delete replace zip import");
      for (const c of comps ?? []) items.push({ id: `c-${c.id}`, label: c.name, group: "Components", to: `${base}/components/${c.id}`, hint: c.group });
      for (const d of docs ?? []) items.push({ id: `d-${d.id}`, label: d.title, group: "Docs", to: `${base}/docs/${d.id}` });
      for (const t of tokenNames(tokens?.document)) items.push({ id: `t-${t.kind}-${t.name}`, label: t.name, group: "Tokens", to: `${base}/tokens`, hint: t.kind });
    } else if (n > 0) {
      const v = `${base}/v/${n}`;
      for (const [label, path] of [["Tokens", "tokens"], ["Components", "components"], ["Docs", "docs"], ["Assets", "assets"], ...(ds.myRole === "viewer" ? [["People", "people"]] : [])])
        items.push({ id: `s-${path}`, label, group: ds.name, to: `${v}/${path}` });
      const snap = release?.snapshot as unknown as Snapshot | undefined;
      for (const c of snap?.components ?? []) items.push({ id: `c-${c.name}`, label: c.name, group: "Components", to: `${v}/components/${encodeURIComponent(c.name)}`, hint: c.group });
      for (const d of snap?.docs ?? []) items.push({ id: `d-${d.slug}`, label: d.title, group: "Docs", to: `${v}/docs/${encodeURIComponent(d.slug)}` });
      for (const t of tokenNames(snap?.tokens)) items.push({ id: `t-${t.kind}-${t.name}`, label: t.name, group: "Tokens", to: `${v}/tokens`, hint: t.kind });
    }
    return items;
  }, [id, ds, editor, n, comps, docs, tokens, release]);
}

/** Actions the palette can run: app-wide ones, plus the open design system's when you can edit it. */
function useCommands(dsId: string | undefined): SearchItem[] {
  const nav = useNavigate();
  const qc = useQueryClient();
  const logout = useLogout();
  const ds = useQuery({ queryKey: k.ds(dsId ?? ""), queryFn: () => api.designSystems.get(dsId!), enabled: !!dsId }).data;
  return useMemo(() => {
    const cmd = (id: string, label: string, action: Pick<SearchItem, "to" | "run">, keywords = "") => ({ id: `cmd-${id}`, label, group: "Commands", keywords, ...action });
    const items: SearchItem[] = [];
    if (ds && dsId && (ds.myRole === "owner" || ds.myRole === "editor")) {
      const base = `/ds/${dsId}`;
      if (!ds.archivedAt) items.push(
        cmd("new-component", "New component", { to: `${base}/components/new` }, `add create ${ds.name}`),
        cmd("new-doc", "New doc page", { to: `${base}/docs/new` }, `add create documentation ${ds.name}`),
        cmd("publish", "Publish a release", { to: `${base}/releases?publish=1` }, `release version ${ds.name}`),
      );
      items.push(cmd("styles", "Open Shared styles", { to: `${base}/components/styles` }, "css"));
      if (ds.myRole === "owner") items.push(cmd("archive", ds.archivedAt ? `Restore ${ds.name} from the archive` : `Archive ${ds.name}`, {
        run: () => api.designSystems.setArchived(dsId, !ds.archivedAt).then((r) => {
          qc.setQueryData(k.ds(dsId), r);
          void qc.invalidateQueries({ queryKey: ["design-systems"] });
          toast(r.archivedAt ? "Archived. It's read-only until you restore it" : "Restored from the archive");
        }, (e) => handleMutationError(e)),
      }, "archive unarchive restore read-only"));
    }
    items.push(
      cmd("new-ds", "New design system", { to: "/?new=design-system" }, "create add"),
      cmd("import", "Import a design system", { to: "/?new=import" }, "zip upload"),
      cmd("theme-light", "Use light theme", { run: () => setThemePref("light") }, "appearance mode"),
      cmd("theme-dark", "Use dark theme", { run: () => setThemePref("dark") }, "appearance mode night"),
      cmd("theme-system", "Use system theme", { run: () => setThemePref("system") }, "appearance mode auto"),
      cmd("top", "Scroll to top", { run: scrollToTop }, "back up"),
      // mutateAsync: the palette has closed (unmounted) by the time this settles, which would drop mutate()'s own callbacks.
      cmd("sign-out", "Sign out", { run: () => logout.mutateAsync().then(() => nav("/login"), (e) => handleMutationError(e)) }, "log out logout"),
    );
    return items;
  }, [ds, dsId, qc, logout, nav]);
}

/** The search button in the top bar, and the search dialog it opens (also Ctrl+K / ⌘K anywhere). */
export function SearchButton({ compact }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (compact) return; // both buttons are mounted (one hidden by CSS); only one may own the shortcut
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compact]);
  return (
    <>
      {compact
        ? <Button variant="ghost" aria-label="Search" onClick={() => setOpen(true)}><Search size={18} /></Button>
        : <Button onClick={() => setOpen(true)} aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"} aria-label="Search or run a command" className="w-40 shrink-0 justify-start text-neutral-500 lg:w-80">
            <Search size={14} className="shrink-0" /><span className="truncate lg:hidden">Search…</span><span className="hidden truncate lg:inline">Search or run a command…</span><kbd className="ml-auto shrink-0 rounded border border-neutral-300 px-1.5 text-[11px] font-medium text-neutral-500">{isMac ? "⌘K" : "Ctrl K"}</kbd>
          </Button>}
      {open && <SearchDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dsId = useMatch("/ds/:id/*")?.params.id;
  const lists = useQueries({ queries: SCOPES.map((s) => ({ queryKey: k.list(s), queryFn: () => api.designSystems.list(s) })) });
  const inside = useDesignSystemItems(dsId, true);
  const commands = useCommands(dsId);
  // Commands come last: on an empty query, Enter shouldn't run one by accident.
  const all = useMemo(() => [
    ...inside,
    ...lists.flatMap((l, i) => (l.data ?? []).map((d: DesignSystemSummary) => ({ id: `ds-${d.id}`, label: d.name, group: "Design systems", to: `/ds/${d.id}`, hint: SCOPE_HINT[SCOPES[i]], keywords: d.ownerName }))),
    ...APP_PAGES,
    ...commands,
  ], [commands, inside, lists]);
  const results = useMemo(() => searchItems(all, query), [all, query]);
  useEffect(() => setActive(0), [results]); // data arriving late reorders results: never leave a stale highlight
  const loading = lists.some((l) => l.isLoading);
  const go = (item: SearchItem | undefined) => {
    if (!item) return;
    onClose();
    if (item.run) item.run(); else if (item.to) nav(item.to);
  };
  const optionId = (i: number) => `${listId}-${i}`;
  useEffect(() => { document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" }); });

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Search and commands" description="Find design systems, pages, components, docs and tokens, or run a command.">
      <input autoFocus role="combobox" aria-expanded={results.length > 0} aria-controls={listId} aria-autocomplete="list" aria-label="Search"
        aria-activedescendant={results.length ? optionId(active) : undefined} placeholder="Type to search or run a command…" value={query}
        className="h-11 w-full rounded-lg border border-neutral-300 bg-surface px-3 text-[15px] outline-none focus-visible:border-accent"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); go(results[active]); }
        }} />
      <div id={listId} role="listbox" aria-label="Results" className="mt-3 max-h-[55dvh] overflow-auto">
        {[...new Set(results.map((r) => r.group))].map((group, g) => (
          <div key={group} role="group" aria-labelledby={`${listId}-g${g}`}>
            <p id={`${listId}-g${g}`} className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">{group}</p>
            {results.map((r, i) => r.group !== group ? null : (
              <div key={r.id} id={optionId(i)} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={() => go(r)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm ${i === active ? "bg-neutral-100" : ""}`}>
                <span className="truncate">{r.label}</span>{r.hint && <span className="shrink-0 text-xs text-neutral-500">{r.hint}</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
      <p role="status" className="px-2 pt-2 text-sm text-neutral-500">{results.length ? `${results.length} result${results.length === 1 ? "" : "s"}` : loading ? "Loading…" : "No results"}</p>
    </Modal>
  );
}
