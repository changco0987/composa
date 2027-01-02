import { diffSnapshots, importTokens, mergeTokens, replaceTokens, TOKEN_FORMAT_NAMES, TokenDocumentSchema, countChanges, type Snapshot, type TokenDocument, type TokenImport } from "@composa/schemas";
import { useMemo, useRef, useState } from "react";
import { ChangeList } from "../../../shared/ChangeList.tsx";
import { Dropzone } from "../../../shared/Dropzone.tsx";
import { ImportSummary } from "../../../shared/ImportSummary.tsx";
import { toast } from "../../../shared/toast.tsx";
import { Button, Modal } from "../../../shared/ui.tsx";
import { useSaveTokens } from "../api/queries.ts";

type How = "merge" | "replace";
// diffSnapshots compares whole snapshots; only the tokens differ here.
const asSnapshot = (tokens: unknown) => ({ format: 1, name: "", description: "", styles: "", tokens, components: [], docs: [], assets: [] }) as unknown as Snapshot;

/** Brings tokens from another tool's file into this draft: merged in (add + update) or replacing all tokens. */
export function ImportTokensDialog({ id, doc, version, release, open, onOpenChange }: { id: string; doc: TokenDocument; version: number; release: () => void; open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useSaveTokens(id, { saved: release, release }); // an import replaces what the editor shows
  const [file, setFile] = useState<File | null>(null);
  const [read, setRead] = useState<TokenImport | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [how, setHow] = useState<How>("merge");
  const latest = useRef(0);
  const reset = () => { setFile(null); setRead(null); setReadError(null); setHow("merge"); save.reset(); };
  const choose = async (f: File) => {
    reset(); setFile(f);
    const n = ++latest.current;
    const text = await f.text();
    if (n !== latest.current) return; // a newer file was chosen meanwhile
    try { setRead(importTokens(text, f.name)); } catch (e) { setReadError(e instanceof Error ? e.message : String(e)); }
  };
  const result = useMemo(() => {
    if (!read) return null;
    const current = doc as unknown as Record<string, unknown>;
    const next = how === "merge" ? mergeTokens(current, read.tokens) : replaceTokens(current, read.tokens);
    const valid = TokenDocumentSchema.safeParse(next);
    const diff = diffSnapshots(asSnapshot(current), asSnapshot(next));
    return { next: next as unknown as TokenDocument, diff, changes: countChanges(diff), problem: valid.success ? null : valid.error.issues[0]?.message ?? "The result isn't valid." };
  }, [read, how, doc]);
  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }} title="Import tokens"
      description="Bring in tokens from Tokens Studio for Figma, a W3C/DTCG file, Style Dictionary or CSS variables. You'll see the changes before anything is saved.">
      <div className="space-y-3">
        <Dropzone label="Choose a token file" hint="or drop it here (.json or .css)" accept=".json,.css,.tokens,application/json,text/css" file={file} onFile={choose} disabled={save.isPending} />
        {readError && <p role="alert" className="text-sm text-red-600">{readError}</p>}
        {read && <ImportSummary title={`${TOKEN_FORMAT_NAMES[read.format]}: ${read.count} tokens`} leftOutTitle="Tokens that will be skipped" leftOut={read.skipped}
          counts={[["colours", read.tokens.color?.tokens.length ?? 0], ["spacing", read.tokens.spacing?.tokens.length ?? 0], ["radius", read.tokens.radius?.tokens.length ?? 0], ["shadows", read.tokens.shadow?.tokens.length ?? 0], ["text styles", (read.tokens.type?.groups ?? []).reduce((n, g) => n + g.styles.length, 0)]]} />}
        {read && (
          <fieldset className="space-y-1.5 text-sm">
            <legend className="mb-1 font-medium">How to bring them in</legend>
            <label className="flex items-start gap-2"><input type="radio" name="how" className="mt-1" checked={how === "merge"} onChange={() => setHow("merge")} />
              <span><span className="font-medium">Merge</span>: add new tokens and update ones with the same name. Nothing is removed.</span></label>
            <label className="flex items-start gap-2"><input type="radio" name="how" className="mt-1" checked={how === "replace"} onChange={() => setHow("replace")} />
              <span><span className="font-medium">Replace</span>: each kind of token in the file (colours, spacing, radius, shadows, text styles) replaces that kind in the draft. Kinds the file doesn't have stay.</span></label>
          </fieldset>
        )}
        {result && (result.problem ? <p role="alert" className="text-sm text-red-600">{result.problem}</p>
          : result.changes === 0 ? <p role="status" className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm">The draft already has these tokens. Nothing would change.</p>
          : <><p className="text-sm">{result.changes} change{result.changes === 1 ? "" : "s"} to the tokens:</p><ChangeList diff={result.diff} label="Changes the import would make" /></>)}
        {save.error && <p role="alert" className="text-sm text-red-600">{save.error.message}</p>}
        <p className="text-xs text-neutral-500">Unsaved edits on this page are replaced by the imported result.</p>
        <div className="flex justify-end">
          <Button variant="primary" disabled={!result || !!result.problem || result.changes === 0 || save.isPending}
            onClick={() => save.mutate({ document: result!.next, version }, { onSuccess: () => { toast(`Imported ${result!.changes} token change${result!.changes === 1 ? "" : "s"}`); reset(); onOpenChange(false); } })}>
            Import tokens
          </Button>
        </div>
      </div>
    </Modal>
  );
}
