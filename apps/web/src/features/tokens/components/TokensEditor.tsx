import { describeIssuePath, validateTokenDocument, type TokenDocument, type ValidationIssue } from "@composa/schemas";
import * as Tabs from "@radix-ui/react-tabs";
import { useMemo, useState } from "react";
import { CodeEditor } from "../../../shared/CodeEditor.tsx";
import { Badge, Button } from "../../../shared/ui.tsx";
import { useUnsavedGuard } from "../../../shared/useUnsavedGuard.ts";
import { ColorTable, RadiusTable, ShadowTable, SpacingTable, type Check, type Patch } from "./TokenTables.tsx";
import { tokenHelp } from "./TokenHelp.tsx";
import { TypeEditor } from "./TypeEditor.tsx";

const tab = "h-11 shrink-0 border-b-2 border-transparent px-3 text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-900 data-[state=active]:border-brand data-[state=active]:text-neutral-900 disabled:opacity-40";

/** Mount with `key` from useEditBase: a reload starts over, a save keeps what was typed since (see useEditBase). */
export function TokensEditor({ doc, readOnly = false, onSave, onDirty, saving }: { doc: TokenDocument; readOnly?: boolean; onSave?: (d: TokenDocument) => void; onDirty?: (dirty: boolean) => void; saving?: boolean }) {
  const [draft, setDraft] = useState(doc);
  // A save landing moves `doc` onto the saved copy without a remount: take the server's copy unless edited since.
  const [sent, setSent] = useState<TokenDocument | null>(null);
  const [lastDoc, setLastDoc] = useState(doc);
  if (doc !== lastDoc) { setLastDoc(doc); if (draft === sent) setDraft(doc); }
  const [tabValue, setTabValue] = useState("color");
  const [raw, setRaw] = useState("");
  const [rawIssues, setRawIssues] = useState<ValidationIssue[]>([]);
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(doc), [draft, doc]);
  const issues = useMemo(() => validateTokenDocument(draft), [draft]);
  // A field's error shows once the user has left it, or for every field after a Save attempt; new empty rows stay quiet.
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  // Touched fields are tracked by row position, so forget them when rows are added or removed.
  const shape = [draft.color, draft.spacing, draft.radius, draft.shadow].map((g) => g?.tokens.length).join() + "|" + (draft.type?.groups ?? []).map((g) => g.styles.length).join();
  const [lastShape, setLastShape] = useState(shape);
  if (shape !== lastShape) { setLastShape(shape); setTouched(new Set()); }
  if (showAll && issues.length === 0) setShowAll(false);
  const visible = showAll ? issues : issues.filter((i) => touched.has(i.path));
  const check: Check = {
    invalid: (p) => visible.some((i) => i.path === p),
    touch: (p) => setTouched((t) => (t.has(p) ? t : new Set(t).add(p))),
  };
  useUnsavedGuard(dirty, { onDirty }); // read-only views are never dirty; an archive mid-edit keeps the warning for unsaved changes

  const patch: Patch = (fn) => setDraft((d) => { const c = structuredClone(d); fn(c); return c; });

  const onRaw = (text: string) => {
    setRaw(text);
    try {
      const parsed = JSON.parse(text);
      const found = validateTokenDocument(parsed);
      setRawIssues(found);
      if (found.length === 0) setDraft(parsed);
    } catch (e) {
      setRawIssues([{ path: "", message: `Invalid JSON: ${(e as Error).message}` }]);
    }
  };
  const changeTab = (v: string) => {
    if (v === "raw") { setRaw(JSON.stringify(draft, null, 2)); setRawIssues([]); }
    setTabValue(v);
  };
  // On the Raw tab, its own parse errors come first; after a Save attempt the form's errors show there too.
  const shown = tabValue === "raw" ? (rawIssues.length > 0 ? rawIssues : visible) : visible;
  const save = () => { if (issues.length > 0) return setShowAll(true); setSent(draft); onSave?.(draft); };
  const rawBroken = rawIssues.length > 0;
  const help = useMemo(() => tokenHelp(readOnly), [readOnly]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {!readOnly && <Button variant="primary" disabled={!dirty || (tabValue === "raw" && rawBroken) || saving} onClick={save}>Save</Button>}
        {dirty && !readOnly && <Badge tone="amber">Unsaved changes</Badge>}
      </div>
      {shown.length > 0 && (
        <ul role="alert" aria-label="Validation errors" className="mb-4 animate-fade space-y-1 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {shown.map((i, n) => <li key={n}>{i.path && <strong className="font-semibold">{describeIssuePath(i.path, tabValue === "raw" ? undefined : draft)}: </strong>}{i.message}</li>)}
        </ul>
      )}
      <Tabs.Root value={tabValue} onValueChange={changeTab}>
        <Tabs.List aria-label="Token sections" className="-mx-4 mb-4 flex overflow-x-auto border-b border-neutral-200 px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
          <Tabs.Trigger className={tab} value="color" disabled={rawBroken && tabValue === "raw"}>Colors</Tabs.Trigger>
          <Tabs.Trigger className={tab} value="type" disabled={rawBroken && tabValue === "raw"}>Typography</Tabs.Trigger>
          <Tabs.Trigger className={tab} value="spacing" disabled={rawBroken && tabValue === "raw"}>Spacing</Tabs.Trigger>
          <Tabs.Trigger className={tab} value="radius" disabled={rawBroken && tabValue === "raw"}>Radius</Tabs.Trigger>
          <Tabs.Trigger className={tab} value="shadow" disabled={rawBroken && tabValue === "raw"}>Shadow</Tabs.Trigger>
          {!readOnly && <Tabs.Trigger className={tab} value="raw">Raw JSON</Tabs.Trigger>}
        </Tabs.List>
        <Tabs.Content value="color">{help.color}<ColorTable doc={draft} readOnly={readOnly} patch={patch} check={check} /></Tabs.Content>
        <Tabs.Content value="type">{help.type}<TypeEditor doc={draft} readOnly={readOnly} patch={patch} check={check} /></Tabs.Content>
        <Tabs.Content value="spacing">{help.spacing}<SpacingTable doc={draft} readOnly={readOnly} patch={patch} check={check} /></Tabs.Content>
        <Tabs.Content value="radius">{help.radius}<RadiusTable doc={draft} readOnly={readOnly} patch={patch} check={check} /></Tabs.Content>
        <Tabs.Content value="shadow">{help.shadow}<ShadowTable doc={draft} readOnly={readOnly} patch={patch} check={check} /></Tabs.Content>
        <Tabs.Content value="raw">{help.raw}<CodeEditor label="Raw token JSON" language="json" path="tokens.json" value={raw} onChange={onRaw} height="min(520px, 70dvh)" /></Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
