import type { ComponentInput } from "@composa/api-client";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { cssVariables, type TokenDocument } from "@composa/schemas";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useArchived, useDraftStyles, useDraftTokens } from "../../../shared/api/hooks.ts";
import type { EditorHints } from "../../../shared/editorHints.ts";
import { Button, ConfirmDialog, ErrorBox, Loading, HowTo, PageTitle, buttonClass } from "../../../shared/ui.tsx";
import { CodeEditor } from "../../../shared/CodeEditor.tsx";
import { useEditBase } from "../../../shared/useEditBase.ts";
import { useUnsavedGuard } from "../../../shared/useUnsavedGuard.ts";
import { Badge } from "../../../shared/ui.tsx";
import { useComponents, useDeleteComponent, useSaveComponent, useSaveStyles } from "../api/queries.ts";
import { ComponentForm } from "../components/ComponentForm.tsx";
import { ComponentCatalog, ComponentDetailView } from "../components/Views.tsx";

function useAssets(id: string) {
  const comps = useComponents(id), tokens = useDraftTokens(id), styles = useDraftStyles(id);
  return { comps, tokens, styles, loading: comps.isLoading || tokens.isLoading || styles.isLoading, error: comps.data && tokens.data && styles.data ? null : comps.error ?? tokens.error ?? styles.error }; // a failed refetch keeps showing what we have
}

export function ComponentsPage() {
  const id = useParams().id!;
  const { comps, tokens, styles, loading, error } = useAssets(id);
  const archived = useArchived();
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div>
      <PageTitle actions={<>
        <Link to={`/ds/${id}/components/styles`} className={buttonClass()}>Shared styles</Link>
        {archived ? <Button variant="primary" disabled><Plus size={14} />New component</Button>
          : <Link to={`/ds/${id}/components/new`} className={buttonClass("primary")}><Plus size={14} />New component</Link>}
      </>}>Components</PageTitle>
      <HowTo>
        <ul>
          <li>Each card is a live preview of a component, drawn with this design system's tokens and <strong>Shared styles</strong>. Click a name to see its specs, the measurements and tokens you need to build it.</li>
          <li><strong>New component</strong>: write its HTML with the class names from Shared styles. Use <code>var(--token-name)</code> for any extra values.</li>
          <li><strong>Shared styles</strong>: the CSS every preview uses. Write a class once there, then use it in any component.</li>
          <li>Components are grouped by their <strong>Group</strong> field, for example Buttons or Forms.</li>
        </ul>
      </HowTo>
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
  const { base: comp, setDirty, release } = useEditBase(comps.data?.find((c) => c.id === cid));
  const save = useSaveComponent(id, release);
  const del = useDeleteComponent(id);
  const [editing, setEditing] = useState(cid === "new");
  const [confirm, setConfirm] = useState(false);
  const archived = useArchived();
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const isNew = cid === "new";
  if (!isNew && !comp) return <ErrorBox error={new Error("Component not found")} />;
  const doc = tokens.data!.document, css = styles.data!.css;
  return (
    <div>
      <PageTitle actions={!isNew && <>
        {!editing && <Button disabled={archived} onClick={() => setEditing(true)}><Pencil size={14} />Edit</Button>}
        <Button variant="danger" disabled={archived} onClick={() => setConfirm(true)}><Trash2 size={14} />Delete</Button>
      </>} back={{ to: `/ds/${id}/components`, label: "Components" }}>{isNew ? "New component" : comp!.name}</PageTitle>
      {editing && !archived && (
        <HowTo title="How to fill in a component">
          <dl>
            <dt>Name</dt><dd>What the component is called, such as Primary button.</dd>
            <dt>Group</dt><dd>The section it's listed under on the Components page.</dd>
            <dt>Subtitle</dt><dd>An optional short description shown next to the name.</dd>
            <dt>Preview height (px)</dt><dd>How tall the preview box is, from 40 to 2000. Make it tall enough that nothing is cut off.</dd>
            <dt>Preview HTML</dt><dd>The markup to show, such as <code>&lt;button class="btn btn--primary"&gt;Save&lt;/button&gt;</code>. Classes come from Shared styles, and an inline <code>style</code> can use tokens: <code>style="gap: var(--space-2)"</code>. Press <code>Ctrl+Space</code> for token and class suggestions. Scripts and images from the web don't load in previews.</dd>
            <dt>README</dt><dd>Markdown notes for people building with it: when to use it, its variants, and accessibility notes.</dd>
          </dl>
          <p>The live preview at the bottom updates as you type. Click <strong>Save</strong> to keep the draft.</p>
        </HowTo>
      )}
      {editing ? (
        <ComponentForm key={comp?.version ?? "new"} initial={comp ?? blank} doc={doc} styles={css} saving={save.isPending} readOnly={archived} onDirty={setDirty}
          onSave={(input) => save.mutate({ componentId: comp?.id, version: comp?.version, input }, {
            onSuccess: (r) => { if (isNew) nav(`/ds/${id}/components/${r.id}`, { replace: true }); else setEditing(false); },
          })} />
      ) : <ComponentDetailView component={comp!} doc={doc} styles={css} editable />}
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} danger title="Delete component" description={`Delete ${comp?.name}? Published releases are not affected.`} confirmLabel="Delete" busy={del.isPending}
        onConfirm={() => del.mutate(cid, { onSuccess: () => nav(`/ds/${id}/components`) })} />
    </div>
  );
}

export function StylesPage() {
  const id = useParams().id!;
  const q = useDraftStyles(id);
  const { base, key, setDirty, release, saved } = useEditBase(q.data);
  const save = useSaveStyles(id, { saved, release });
  const tokens = useDraftTokens(id).data?.document;
  const archived = useArchived();
  if (q.isLoading) return <Loading />;
  if (!base) return <ErrorBox error={q.error} />;
  return <StylesEditor key={key} css={base.css} tokens={tokens} readOnly={archived} saving={save.isPending} onDirty={setDirty} onSave={(css) => save.mutate({ css, version: base.version })} />;
}

function StylesEditor({ css, tokens, onSave, onDirty, saving, readOnly }: { css: string; tokens?: TokenDocument; onSave: (c: string) => void; onDirty: (dirty: boolean) => void; saving: boolean; readOnly: boolean }) {
  const [text, setText] = useState(css);
  // A save landing moves `css` onto the saved copy without a remount: take the server's copy unless edited since.
  const [sent, setSent] = useState<string | null>(null);
  const [lastCss, setLastCss] = useState(css);
  if (css !== lastCss) { setLastCss(css); if (text === sent) setText(css); }
  const hints = useMemo<EditorHints>(() => ({ variables: tokens ? cssVariables(tokens) : [] }), [tokens]);
  const dirty = text !== css;
  useUnsavedGuard(dirty, { onDirty });
  return (
    <div>
      <PageTitle actions={<>{dirty && <Badge tone="amber">Unsaved changes</Badge>}<Button variant="primary" disabled={readOnly || !dirty || saving || text.length > 512 * 1024} onClick={() => { setSent(text); onSave(text); }}>Save</Button></>} back={{ to: "..", label: "Components" }}>Shared styles</PageTitle>
      <HowTo>
        <p>This is the CSS behind every component preview. Define a class here once, for example <code>.btn {"{ padding: var(--space-2) var(--space-4); border-radius: var(--radius-md); }"}</code>, then use <code>class="btn"</code> in any component's Preview HTML.</p>
        <p>Type <code>var(--</code> for a list of this design system's tokens; hover over a variable to see its value. Using tokens instead of fixed values means a token change updates every component.</p>
      </HowTo>
      <CodeEditor label="Shared styles CSS" language="css" value={text} onChange={setText} readOnly={readOnly} height={560} hints={hints} />
    </div>
  );
}
