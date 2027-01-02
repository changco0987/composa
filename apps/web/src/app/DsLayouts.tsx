import { api, ApiError, type DesignSystemSummary } from "@composa/api-client";
import { tokensToCss, toTailwindTheme } from "@composa/schemas";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, Copy, Download } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useParams, useSearchParams } from "react-router";
import { CopyDialog, PresenceStack, StatusBadges } from "../features/design-systems/index.ts";
import { PublishDialog } from "../features/releases/index.ts";
import { useDesignSystem, useDraftTokens } from "../shared/api/hooks.ts";
import { k } from "../shared/api/keys.ts";
import { downloadText } from "../shared/download.ts";
import { Button, ErrorBox, Loading, buttonClass } from "../shared/ui.tsx";

const canEdit = (ds: DesignSystemSummary) => ds.myRole === "owner" || ds.myRole === "editor";
const navCls = ({ isActive }: { isActive: boolean }) =>
  `relative flex h-10 shrink-0 snap-start items-center rounded-lg px-3 text-sm font-medium transition-colors duration-150 ${isActive ? "bg-surface text-neutral-900 ring-1 ring-neutral-200 md:bg-neutral-100 md:ring-0" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"}`;

/** Section nav: a sticky sidebar from md up, a scrollable tab strip on phones. Content re-animates per section. */
function Sections({ label, links }: { label: string; links: string[][] }) {
  const { pathname } = useLocation();
  const strip = useRef<HTMLElement>(null);
  // Phones: keep the active tab visible in the strip (horizontal only; the page itself doesn't scroll).
  useEffect(() => {
    const nav = strip.current, active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && active && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = active.offsetLeft - nav.clientWidth / 2 + active.offsetWidth / 2;
  }, [pathname]);
  return (
    <div className="flex flex-col gap-4 md:flex-row md:gap-8">
      <nav ref={strip} aria-label={label} className="-mx-4 flex snap-x gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:sticky md:top-24 md:mx-0 md:w-48 md:flex-col md:self-start md:overflow-visible md:px-0">
        {links.map(([to, text]) => <NavLink key={to} to={to} className={navCls}>{text}</NavLink>)}
      </nav>
      <div key={pathname} className="min-w-0 flex-1 animate-in"><Outlet /></div>
    </div>
  );
}

/** Section name for presence: the path part after /ds/:id ("tokens", "components", …), or "release" in a release view. */
const sectionOf = (path: string) => { const p = path.split("/")[3]; return p === "v" ? "release" : p || null; };

function DsHeader({ id, title, badges, actions }: { id: string; title: string; badges: ReactNode; actions: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div className="min-w-0">
        <h1 className="display break-words text-[26px] leading-tight sm:text-[36px]">{title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">{badges}<span className="ml-2"><PresenceStack id={id} section={sectionOf(pathname)} /></span></div>
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

/** The API hides design systems you can't open behind 404, and answers 403 below the role an action needs. */
const accessDenied = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 404);

/** Loads the summary once for everything under /ds/:id. */
export function DsGate() {
  const id = useParams().id!;
  const q = useDesignSystem(id);
  const client = useQueryClient();
  // A 403/404 from anything in this design system may mean access was removed or reduced: re-read the summary,
  // which then either leaves (below) or carries the new role (WorkspaceLayout sends readers to the release view).
  useEffect(() => {
    const recheck = () => client.invalidateQueries({ queryKey: k.ds(id), exact: true });
    const offQueries = client.getQueryCache().subscribe((e) => {
      const [scope, dsId] = e.query.queryKey;
      // Not the summary itself: its own 404 is handled below, and re-checking it would loop.
      if (e.type === "updated" && e.action.type === "error" && accessDenied(e.action.error) && dsId === id
        && (scope === "presence" || (scope === "ds" && e.query.queryKey.length > 2))) recheck();
    });
    const offMutations = client.getMutationCache().subscribe((e) => {
      if (e.type === "updated" && e.action.type === "error" && accessDenied(e.action.error)) recheck();
    });
    return () => { offQueries(); offMutations(); };
  }, [client, id]);
  if (q.isLoading) return <Loading />;
  // Even with a copy on screen: what's loaded stays out of reach once access is gone.
  if (accessDenied(q.error)) return (
    <div role="alert" className="animate-fade rounded-xl border border-neutral-300 bg-neutral-100 p-6 text-sm text-neutral-700">
      <p className="font-medium text-neutral-900">You don't have access to this design system.</p>
      <p className="mt-1">It was deleted, or the owner removed you. <Link to="/" className="font-medium underline">Back to your design systems</Link></p>
    </div>
  );
  if (!q.data) return <ErrorBox error={q.error ?? new Error("Not found")} />;
  return <Outlet />;
}

export function DsIndex() {
  const id = useParams().id!;
  const ds = useDesignSystem(id).data!;
  if (canEdit(ds)) return <Navigate to="tokens" replace />;
  if (ds.latestRelease != null) return <Navigate to={`v/${ds.latestRelease}/tokens`} replace />;
  return <p className="p-6 text-neutral-600">Nothing published yet.</p>;
}

function ExportMenu({ id, name }: { id: string; name: string }) {
  const tokens = useDraftTokens(id);
  const doc = async () => {
    const r = tokens.data ?? (await api.draft.tokens(id));
    return r.document;
  };
  const item = "flex h-10 cursor-pointer items-center rounded-md px-3 text-sm outline-none transition-colors data-[highlighted]:bg-neutral-100";
  return (
    <Menu.Root>
      <Menu.Trigger asChild><Button><Download size={14} />Export</Button></Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} className="z-50 min-w-52 rounded-xl border border-neutral-300 bg-surface p-1 data-[state=open]:animate-slide-down">
          <Menu.Item asChild className={item}><a href={api.draft.exportUrl(id)} download>Download zip</a></Menu.Item>
          <Menu.Item className={item} onSelect={async () => downloadText(`${name}-variables.css`, tokensToCss(await doc()))}>CSS variables</Menu.Item>
          <Menu.Item className={item} onSelect={async () => downloadText(`${name}-theme.css`, toTailwindTheme(await doc()))}>Tailwind theme</Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function WorkspaceLayout() {
  const id = useParams().id!;
  const ds = useDesignSystem(id).data!;
  const [publishing, setPublishing] = useState(false);
  const [copying, setCopying] = useState(false);
  const archived = !!ds.archivedAt;
  // ?publish=1 (from the command palette) opens the publish dialog once.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get("publish") !== "1") return;
    setParams((p) => { p.delete("publish"); return p; }, { replace: true });
    if (!archived) setPublishing(true);
  }, [params, setParams, archived]);
  if (!canEdit(ds)) return <Navigate to={`/ds/${id}`} replace />;
  const links = [["tokens", "Tokens"], ["components", "Components"], ["docs", "Docs"], ["assets", "Assets"], ["releases", "Releases"], ...(ds.myRole === "owner" ? [["sharing", "Sharing"]] : ds.myRole !== "reader" ? [["people", "People"]] : []), ["settings", "Settings"]];
  return (
    <div>
      <DsHeader id={id} title={ds.name} badges={<StatusBadges ds={ds} />} actions={<>
        <Button onClick={() => setCopying(true)}><Copy size={14} />Make a copy</Button>
        <ExportMenu id={id} name={ds.name} />
        <Button variant="primary" disabled={archived} onClick={() => setPublishing(true)}>Publish</Button>
      </>} />
      {archived && (
        <p role="status" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-neutral-300 bg-neutral-100 px-4 py-3 text-sm text-neutral-700">
          <Archive size={16} aria-hidden />
          Archived on {new Date(ds.archivedAt!).toLocaleDateString()}. Everything here is read-only.
          {ds.myRole === "owner" ? <Link to={`/ds/${id}/settings`} className="font-medium underline">Restore it in Settings</Link> : " The owner can restore it."}
        </p>
      )}
      <Sections label="Design system sections" links={links} />
      <PublishDialog id={id} open={publishing} onOpenChange={setPublishing} />
      {copying && <CopyDialog id={id} sourceName={ds.name} open onOpenChange={setCopying} />}
    </div>
  );
}

export function ReleaseLayout() {
  const { id, n } = useParams() as { id: string; n: string };
  const ds = useDesignSystem(id).data!;
  const [copying, setCopying] = useState(false);
  return (
    <div>
      <DsHeader id={id} title={ds.name} badges={<><span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-medium text-green-900">v{n} (read-only)</span>{ds.archivedAt && <span className="rounded-full bg-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-900">Archived</span>}</>} actions={<>
        <Button onClick={() => setCopying(true)}><Copy size={14} />Make a copy</Button>
        {canEdit(ds) && <Link to={`/ds/${id}`} className={buttonClass()}>Back to draft</Link>}
        <a href={api.releases.exportUrl(id, Number(n))} download className={buttonClass()}><Download size={14} />Download zip</a>
      </>} />
      {/* Viewers and readers only ever see releases, so their People tab lives here. */}
      {copying && <CopyDialog id={id} sourceName={ds.name} release={Number(n)} open onOpenChange={setCopying} />}
      <Sections label="Release sections" links={[["tokens", "Tokens"], ["components", "Components"], ["docs", "Docs"], ["assets", "Assets"], ...(ds.myRole !== "owner" ? [["people", "People"]] : [])]} />
    </div>
  );
}
