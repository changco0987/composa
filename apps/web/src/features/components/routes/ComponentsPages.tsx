import type { ComponentInput } from "@composa/api-client";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { cssVariables, type TokenDocument } from "@composa/schemas";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useDraftStyles, useDraftTokens } from "../../../shared/api/hooks.ts";
import type { EditorHints } from "../../../shared/editorHints.ts";
import { Button, ConfirmDialog, ErrorBox, Loading, PageTitle } from "../../../shared/ui.tsx";
import { CodeEditor } from "../../../shared/CodeEditor.tsx";
import { useUnsavedGuard } from "../../../shared/useUnsavedGuard.ts";
import { Badge } from "../../../shared/ui.tsx";
import { useComponents, useDeleteComponent, useSaveComponent, useSaveStyles } from "../api/queries.ts";
import { ComponentForm } from "../components/ComponentForm.tsx";
import { ComponentCatalog, ComponentDetailView } from "../components/Views.tsx";

function useAssets(id: string) {
  const comps = useComponents(id), tokens = useDraftTokens(id), styles = useDraftStyles(id);
  return { comps, tokens, styles, loading: comps.isLoading || tokens.isLoading || styles.isLoading, error: comps.error ?? tokens.error ?? styles.error };
}

export function ComponentsPage() {
  const id = useParams().id!;
  const { comps, tokens, styles, loading, error } = useAssets(id);
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div>
      <PageTitle actions={<>
        <Link to={`/ds/${id}/components/styles`}><Button>Shared styles</Button></Link>
        <Link to={`/ds/${id}/components/new`}><Button variant="primary"><Plus size={14} />New component</Button></Link>
      </>}>Components</PageTitle>
      <ComponentCatalog components={comps.data!} doc={tokens.data!.document} styles={styles.data!.css} hrefFor={(c) => `/ds/${id}/components/${c.id}`} />
    </div>
  );
}

const blank: ComponentInput = { name: "", group: "Components", subtitle: "", height: 160, readme: "", previewHtml: "" };

export function ComponentPage() {
  const id = useParams().id!;
  const cid = useParams().componentId!;
  const nav = useNavigate();
  const { comps, tokens, styles, loading, error } = useAssets(id);
  const save = useSaveComponent(id);
  const del = useDeleteComponent(id);
  const [editing, setEditing] = useState(cid === "new");
  const [confirm, setConfirm] = useState(false);
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const isNew = cid === "new";
  const comp = comps.data!.find((c) => c.id === cid);
  if (!isNew && !comp) return <ErrorBox error={new Error("Component not found")} />;
  const doc = tokens.data!.document, css = styles.data!.css;
  return (
    <div>
      <PageTitle actions={!isNew && <>
        {!editing && <Button onClick={() => setEditing(true)}><Pencil size={14} />Edit</Button>}
        <Button variant="danger" onClick={() => setConfirm(true)}><Trash2 size={14} />Delete</Button>
      </>} back={{ to: `/ds/${id}/components`, label: "Components" }}>{isNew ? "New component" : comp!.name}</PageTitle>
      {editing ? (
        <ComponentForm key={comp?.version ?? "new"} initial={comp ?? blank} doc={doc} styles={css} saving={save.isPending}
          onSave={(input) => save.mutate({ componentId: comp?.id, version: comp?.version, input }, {
            onSuccess: (r) => { if (isNew) nav(`/ds/${id}/components/${r.id}`, { replace: true }); else setEditing(false); },
          })} />
      ) : <ComponentDetailView component={comp!} doc={doc} styles={css} />}
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} danger title="Delete component" description={`Delete ${comp?.name}? Published releases are not affected.`} confirmLabel="Delete" busy={del.isPending}
        onConfirm={() => del.mutate(cid, { onSuccess: () => nav(`/ds/${id}/components`) })} />
    </div>
  );
}

export function StylesPage() {
  const id = useParams().id!;
  const q = useDraftStyles(id);
  const save = useSaveStyles(id);
  const tokens = useDraftTokens(id).data?.document;
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  return <StylesEditor key={q.data.version} css={q.data.css} tokens={tokens} saving={save.isPending} onSave={(css) => save.mutate({ css, version: q.data.version })} />;
}

function StylesEditor({ css, tokens, onSave, saving }: { css: string; tokens?: TokenDocument; onSave: (c: string) => void; saving: boolean }) {
  const [text, setText] = useState(css);
  const hints = useMemo<EditorHints>(() => ({ variables: tokens ? cssVariables(tokens) : [] }), [tokens]);
  const dirty = text !== css;
  useUnsavedGuard(dirty);
  return (
    <div>
      <PageTitle actions={<>{dirty && <Badge tone="amber">Unsaved changes</Badge>}<Button variant="primary" disabled={!dirty || saving || text.length > 512 * 1024} onClick={() => onSave(text)}>Save</Button></>} back={{ to: "..", label: "Components" }}>Shared styles</PageTitle>
      <CodeEditor label="Shared styles CSS" language="css" value={text} onChange={setText} height={560} hints={hints} />
    </div>
  );
}
