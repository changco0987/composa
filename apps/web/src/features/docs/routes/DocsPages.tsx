import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useArchived } from "../../../shared/api/hooks.ts";
import { Button, ConfirmDialog, ErrorBox, Loading, HowTo, PageTitle, buttonClass } from "../../../shared/ui.tsx";
import { useEditBase } from "../../../shared/useEditBase.ts";
import { useDeleteDoc, useDocs, useSaveDoc } from "../api/queries.ts";
import { DocForm } from "../components/DocForm.tsx";
import { DocBody, DocList } from "../components/Views.tsx";

export function DocsPage() {
  const id = useParams().id!;
  const q = useDocs(id);
  const archived = useArchived();
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <div>
      <PageTitle actions={archived ? <Button variant="primary" disabled><Plus size={14} />New page</Button>
        : <Link to={`/ds/${id}/docs/new`} className={buttonClass("primary")}><Plus size={14} />New page</Link>}>Docs</PageTitle>
      <HowTo>
        <p>Docs are pages of guidance written in Markdown: principles, how to use the components, accessibility rules, changelogs. Click <strong>New page</strong> to write one. Headings, lists, links, tables and code blocks are supported.</p>
        <p>Pages are part of the draft. They're published with the next release, together with tokens and components.</p>
      </HowTo>
      <DocList pages={q.data!} hrefFor={(d) => `/ds/${id}/docs/${q.data!.find((x) => x.slug === d.slug)!.id}`} />
    </div>
  );
}

export function DocPage() {
  const id = useParams().id!;
  const pid = useParams().pageId!;
  const nav = useNavigate();
  const q = useDocs(id);
  const { base: page, setDirty, release } = useEditBase(q.data?.find((d) => d.id === pid));
  const save = useSaveDoc(id, release);
  const del = useDeleteDoc(id);
  const [editing, setEditing] = useState(pid === "new");
  const [confirm, setConfirm] = useState(false);
  const archived = useArchived();
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorBox error={q.error} />;
  const isNew = pid === "new";
  if (!isNew && !page) return <ErrorBox error={new Error("Page not found")} />;
  return (
    <div>
      <PageTitle actions={!isNew && <>
        {!editing && <Button disabled={archived} onClick={() => setEditing(true)}><Pencil size={14} />Edit</Button>}
        <Button variant="danger" disabled={archived} onClick={() => setConfirm(true)}><Trash2 size={14} />Delete</Button>
      </>} back={{ to: `/ds/${id}/docs`, label: "Docs" }}>{isNew ? "New page" : page!.title}</PageTitle>
      {editing ? (
        <DocForm key={page?.version ?? "new"} initial={page ?? { slug: "", title: "", markdown: "", order: q.data.length }} saving={save.isPending} readOnly={archived} onDirty={setDirty}
          onSave={(input) => save.mutate({ pageId: page?.id, version: page?.version, input }, {
            onSuccess: (r) => { if (isNew) nav(`/ds/${id}/docs/${r.id}`, { replace: true }); else setEditing(false); },
          })} />
      ) : <DocBody page={page!} />}
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} danger title="Delete page" description={`Delete ${page?.title}?`} confirmLabel="Delete" busy={del.isPending}
        onConfirm={() => del.mutate(pid, { onSuccess: () => nav(`/ds/${id}/docs`) })} />
    </div>
  );
}
