import { api, type DesignSystemSummary } from "@composa/api-client";
import { tokensToCss, toTailwindTheme } from "@composa/schemas";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Download } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Navigate, Outlet, useParams } from "react-router";
import { StatusBadges } from "../features/design-systems/index.ts";
import { PublishDialog } from "../features/releases/index.ts";
import { useDesignSystem, useDraftTokens } from "../shared/api/hooks.ts";
import { downloadText } from "../shared/download.ts";
import { Button, ErrorBox, Loading } from "../shared/ui.tsx";

const canEdit = (ds: DesignSystemSummary) => ds.myRole === "owner" || ds.myRole === "editor";
const navCls = ({ isActive }: { isActive: boolean }) => `block rounded-lg px-3 py-1.5 text-sm ${isActive ? "bg-neutral-200 font-semibold" : "hover:bg-neutral-100"}`;

/** Loads the summary once for everything under /ds/:id. */
export function DsGate() {
  const id = useParams().id!;
  const q = useDesignSystem(id);
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorBox error={q.error ?? new Error("Not found")} />;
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
  const item = "cursor-pointer rounded px-3 py-1.5 text-sm outline-none data-[highlighted]:bg-neutral-100";
  return (
    <Menu.Root>
      <Menu.Trigger asChild><Button><Download size={14} />Export</Button></Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" className="z-50 min-w-48 rounded-lg border border-neutral-200 bg-surface p-1 shadow-lg">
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
  if (!canEdit(ds)) return <Navigate to={`/ds/${id}`} replace />;
  const links = [["tokens", "Tokens"], ["components", "Components"], ["docs", "Docs"], ["assets", "Assets"], ["releases", "Releases"], ...(ds.myRole === "owner" ? [["sharing", "Sharing"]] : []), ["settings", "Settings"]];
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">{ds.name}</h1><StatusBadges ds={ds} /></div>
        <div className="flex gap-2">
          <ExportMenu id={id} name={ds.name} />
          <Button variant="primary" onClick={() => setPublishing(true)}>Publish</Button>
        </div>
      </div>
      <div className="flex gap-6">
        <nav aria-label="Design system sections" className="w-44 shrink-0 space-y-0.5">
          {links.map(([to, label]) => <NavLink key={to} to={to} className={navCls}>{label}</NavLink>)}
        </nav>
        <div className="min-w-0 flex-1"><Outlet /></div>
      </div>
      <PublishDialog id={id} open={publishing} onOpenChange={setPublishing} />
    </div>
  );
}

export function ReleaseLayout() {
  const { id, n } = useParams() as { id: string; n: string };
  const ds = useDesignSystem(id).data!;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">{ds.name}</h1><span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-900">v{n} (read-only)</span></div>
        <div className="flex gap-2">
          {canEdit(ds) && <Link to={`/ds/${id}`}><Button>Back to draft</Button></Link>}
          <a href={api.releases.exportUrl(id, Number(n))} download><Button><Download size={14} />Download zip</Button></a>
        </div>
      </div>
      <div className="flex gap-6">
        <nav aria-label="Release sections" className="w-44 shrink-0 space-y-0.5">
          {[["tokens", "Tokens"], ["components", "Components"], ["docs", "Docs"], ["assets", "Assets"]].map(([to, label]) => <NavLink key={to} to={to} className={navCls}>{label}</NavLink>)}
        </nav>
        <div className="min-w-0 flex-1"><Outlet /></div>
      </div>
    </div>
  );
}
