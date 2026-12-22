import type { DesignSystemSummary, ListScope } from "@composa/api-client";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Button, ErrorBox, Loading, PageTitle, Select } from "../../../shared/ui.tsx";
import { useDesignSystems, useSaveOrder } from "../api/queries.ts";
import { DesignSystemCard } from "../components/DesignSystemCard.tsx";
import { CreateDialog, ImportDialog } from "../components/dialogs.tsx";

type Scope = ListScope;
const EMPTY: Record<Scope, string> = {
  mine: "You have no design systems yet.",
  shared: "Nothing has been shared with you.",
  public: "No one has opened a design system to everyone yet.",
  archived: "Nothing archived.",
};
const SORTS = {
  custom: "Custom order",
  updated: "Recently updated",
  "name-asc": "Name A–Z",
  "name-desc": "Name Z–A",
  release: "Latest release",
  owner: "Owner",
} as const;
type Sort = keyof typeof SORTS;

const byName = (a: DesignSystemSummary, b: DesignSystemSummary) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
const time = (s: string | null | undefined) => (s ? Date.parse(s) : -Infinity);
/** The server returns the list in the person's custom order; the other sorts are views over it. */
function sorted(list: DesignSystemSummary[], sort: Sort) {
  const l = [...list];
  switch (sort) {
    case "custom": return l;
    case "updated": return l.sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
    case "name-asc": return l.sort(byName);
    case "name-desc": return l.sort((a, b) => byName(b, a));
    case "release": return l.sort((a, b) => time(b.latestReleaseAt) - time(a.latestReleaseAt) || byName(a, b)); // unpublished last
    case "owner": return l.sort((a, b) => a.ownerName.localeCompare(b.ownerName, undefined, { sensitivity: "base" }) || byName(a, b));
  }
}

// The sort choice is a per-browser view preference, like the theme; the custom order itself is saved to the account.
const sortKey = (scope: Scope) => `composa.sort.${scope}`;
function useSortPref(scope: Scope) {
  const [sort, set] = useState<Sort>(() => {
    try { const v = localStorage.getItem(sortKey(scope)); return v && Object.hasOwn(SORTS, v) ? (v as Sort) : "custom"; } catch { return "custom"; }
  });
  const choose = (v: Sort) => { set(v); try { localStorage.setItem(sortKey(scope), v); } catch { /* not persisted */ } };
  return [sort, choose] as const;
}

function SortableCard({ ds }: { ds: DesignSystemSummary }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: ds.id });
  return (
    // The list item itself moves: the entrance animation makes each item its own stacking context, so z-index must sit here.
    <div role="listitem" ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={isDragging ? "relative z-20 opacity-90 [&>*]:shadow-lg" : ""}>
      <DesignSystemCard ds={ds} handle={
        <button ref={setActivatorNodeRef} {...attributes} {...listeners} type="button" aria-label={`Reorder ${ds.name}`} title="Drag to reorder"
          className="grid size-9 cursor-grab touch-none place-items-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-brand active:cursor-grabbing">
          <GripVertical size={16} />
        </button>
      } />
    </div>
  );
}

function Section({ title, scope, note, hideWhenEmpty }: { title: string; scope: Scope; note?: string; hideWhenEmpty?: boolean }) {
  const q = useDesignSystems(scope);
  const save = useSaveOrder(scope);
  const [sort, setSort] = useSortPref(scope);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const list = useMemo(() => sorted(q.data ?? [], sort), [q.data, sort]);
  const name = (id: string | number) => list.find((d) => d.id === id)?.name ?? "design system";
  const place = (id: string | number) => `position ${list.findIndex((d) => d.id === id) + 1} of ${list.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}, ${place(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${name(active.id)} moved to ${place(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `${name(active.id)} dropped at ${place(over.id)}.` : `${name(active.id)} dropped.`),
    onDragCancel: ({ active }) => `Reordering cancelled. ${name(active.id)} is back where it was.`,
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = list.findIndex((d) => d.id === active.id), to = list.findIndex((d) => d.id === over.id);
    save.mutate(arrayMove(list, from, to));
  };
  const empty = q.data?.length === 0;
  if (empty && hideWhenEmpty) return null;
  return (
    <section aria-label={title} className="mb-10">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">{title}</h2>
          {note && <p className="mt-1 text-xs text-neutral-500">{note}</p>}
        </div>
        {!empty && q.data && (
          <label className="flex items-center gap-2 text-xs text-neutral-500">Sort
            <Select aria-label={`Sort ${title}`} className="h-9 w-44 text-sm" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              {Object.entries(SORTS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </Select>
          </label>
        )}
      </div>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : empty ? (
        <p className="text-sm text-neutral-500">{EMPTY[scope]}</p>
      ) : sort === "custom" && list.length > 1 ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} accessibility={{ announcements, screenReaderInstructions: { draggable: "To reorder, press Space or Enter, use the arrow keys to move, then press Space or Enter again to drop, or Escape to cancel." } }}>
          <SortableContext items={list.map((d) => d.id)} strategy={rectSortingStrategy}>
            <div role="list" aria-label={`${title}, custom order`} className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((d) => <SortableCard key={d.id} ds={d} />)}
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        <div role="list" aria-label={title} className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((d) => <div role="listitem" key={d.id}><DesignSystemCard ds={d} /></div>)}
        </div>
      )}
      {sort !== "custom" && list.length > 1 && <p className="mt-3 text-xs text-neutral-500">Switch to "Custom order" to drag cards into your own order.</p>}
    </section>
  );
}

export function HomePage() {
  const [dlg, setDlg] = useState<"create" | "import" | null>(null);
  // ?new=design-system or ?new=import (from the command palette) opens that dialog once.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const want = params.get("new");
    if (!want) return;
    setParams((p) => { p.delete("new"); return p; }, { replace: true });
    if (want === "design-system") setDlg("create"); else if (want === "import") setDlg("import");
  }, [params, setParams]);
  return (
    <div>
      <PageTitle actions={<>
        <Button onClick={() => setDlg("import")}><Upload size={14} />Import</Button>
        <Button variant="primary" onClick={() => setDlg("create")}><Plus size={14} />New design system</Button>
      </>}>Design systems</PageTitle>
      <Section title="My design systems" scope="mine" />
      <Section title="Shared with me" scope="shared" />
      <Section title="Public design systems" scope="public" note="Opened to every signed-in user by their owners. You can view published versions and make your own copy." />
      <Section title="Archived" scope="archived" hideWhenEmpty note="Read-only. The owner can restore one from its Settings." />
      <CreateDialog open={dlg === "create"} onOpenChange={(o) => !o && setDlg(null)} />
      <ImportDialog open={dlg === "import"} onOpenChange={(o) => !o && setDlg(null)} />
    </div>
  );
}
