import { api, ApiError } from "@composa/api-client";
import { countTokens, importTokens, TOKEN_FORMAT_NAMES, type ImportedTokens, type TokenImport } from "@composa/schemas";
import { useMutation } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { z } from "zod";
import { Dropzone } from "../../../shared/Dropzone.tsx";
import { ImportSummary } from "../../../shared/ImportSummary.tsx";
import { toast } from "../../../shared/toast.tsx";
import { Button, Field, Input, Loading, Modal, Textarea } from "../../../shared/ui.tsx";
import { useCopyDesignSystem, useCreateDesignSystem, useCreateFromTokens, useImportDesignSystem } from "../api/queries.ts";

const schema = z.object({ name: z.string().trim().min(1, "Name is required").max(100), description: z.string().max(500) });

export function CreateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const nav = useNavigate();
  const create = useCreateDesignSystem();
  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { name: "", description: "" } });
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="New design system">
      <form className="space-y-3" onSubmit={handleSubmit((v) => create.mutate(v, { onSuccess: (ds) => nav(`/ds/${ds.id}`) }))}>
        <Field label="Name" error={errors.name?.message}>{(id) => <Input id={id} {...register("name")} />}</Field>
        <Field label="Description" error={errors.description?.message}>{(id) => <Textarea id={id} rows={3} {...register("description")} />}</Field>
        {create.error && <p role="alert" className="text-sm text-red-600">{create.error.message}</p>}
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={create.isPending}>Create</Button></div>
      </form>
    </Modal>
  );
}

type Mode = "zip" | "tokens";
const errText = (e: unknown) => (e instanceof ApiError ? (e.problem?.detail ?? e.message) : e instanceof Error ? e.message : null);

/**
 * New design system from a zip (Composa / claude.ai artifact format) or from another tool's token file.
 * Nothing is created until the preview has been looked at and Create is pressed.
 */
export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const nav = useNavigate();
  const [mode, setMode] = useState<Mode>("zip");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [tokens, setTokens] = useState<TokenImport | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const preview = useMutation({ mutationFn: (f: File) => api.designSystems.importPreview(f) });
  const latest = useRef(0); // a slow read of an older file must not overwrite a newer choice
  const imp = useImportDesignSystem();
  const fromTokens = useCreateFromTokens();

  const reset = () => { setFile(null); setName(""); setTokens(null); setReadError(null); preview.reset(); imp.reset(); fromTokens.reset(); };
  const choose = async (f: File) => {
    reset(); setFile(f);
    const n = ++latest.current;
    // Per-call onSuccess only fires for the latest mutate, so an older preview can't rename.
    if (mode === "zip") { preview.mutate(f, { onSuccess: (p) => setName(p.name) }); return; }
    try {
      const text = await f.text();
      if (n !== latest.current) return;
      const r = importTokens(text, f.name);
      setTokens(r); setName(f.name.replace(/\.(json|css|tokens)$/i, "").replace(/[-_.]+/g, " ").trim() || "Imported tokens");
    } catch (e) { if (n === latest.current) setReadError(errText(e)); }
  };
  const busy = preview.isPending || imp.isPending || fromTokens.isPending;
  const ready = mode === "zip" ? preview.isSuccess : tokens != null;
  const err = readError ?? errText(preview.error) ?? errText(imp.error) ?? errText(fromTokens.error);
  const p = preview.data;
  const create = () => {
    const done = { onSuccess: (ds: { id: string }) => { reset(); onOpenChange(false); nav(`/ds/${ds.id}`); } };
    if (mode === "zip" && file) imp.mutate({ file, name: name.trim() }, done);
    else if (tokens) fromTokens.mutate({ name: name.trim(), tokens: tokens.tokens }, done);
  };
  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }} title="Import design system" description="Start a new design system from a file. You'll see what's in it before anything is created.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); create(); }}>
        <fieldset className="flex gap-2" disabled={busy}>
          <legend className="sr-only">What are you importing?</legend>
          {([["zip", "Design system zip"], ["tokens", "Token file"]] as const).map(([v, label]) => (
            <label key={v} className={`flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 text-sm transition-colors ${mode === v ? "border-neutral-900 bg-neutral-50 font-medium" : "border-neutral-300 hover:border-neutral-400"}`}>
              <input type="radio" name="import-mode" className="sr-only" checked={mode === v} onChange={() => { latest.current++; reset(); setMode(v); }} />{label}
            </label>
          ))}
        </fieldset>
        {mode === "zip"
          ? <Dropzone label="Choose a zip" hint="or drop it here. tokens.json, components/, docs (.md) and assets/, up to 20 MB" accept=".zip,application/zip" file={file} onFile={choose} disabled={busy} />
          : <Dropzone label="Choose a token file" hint="or drop it here. Tokens Studio, W3C/DTCG, Style Dictionary (.json) or CSS variables (.css)" accept=".json,.css,.tokens,application/json,text/css" file={file} onFile={choose} disabled={busy} />}
        {preview.isPending && <Loading label="Reading the zip…" />}
        {p && <ImportSummary title="In this zip" leftOutTitle="Files that will be left out" leftOut={p.ignored}
          counts={[["tokens", countTokens(p.snapshot.tokens as ImportedTokens)], ["components", (p.snapshot.components as unknown[]).length], ["doc pages", (p.snapshot.docs as unknown[]).length], ["assets", (p.snapshot.assets as unknown[]).length]]} />}
        {tokens && <ImportSummary title={`${TOKEN_FORMAT_NAMES[tokens.format]}: ${tokens.count} tokens`} leftOutTitle="Tokens that will be skipped" leftOut={tokens.skipped}
          counts={[["colours", tokens.tokens.color?.tokens.length ?? 0], ["spacing", tokens.tokens.spacing?.tokens.length ?? 0], ["radius", tokens.tokens.radius?.tokens.length ?? 0], ["shadows", tokens.tokens.shadow?.tokens.length ?? 0], ["text styles", (tokens.tokens.type?.groups ?? []).reduce((n, g) => n + g.styles.length, 0)]]} />}
        {ready && <Field label="Name">{(id) => <Input id={id} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />}</Field>}
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={!ready || busy || !name.trim()}>Create design system</Button></div>
      </form>
    </Modal>
  );
}

/** New design system of your own from this one's draft or one of its releases. */
export function CopyDialog({ id, sourceName, release, open, onOpenChange }: { id: string; sourceName: string; release?: number; open: boolean; onOpenChange: (o: boolean) => void }) {
  const nav = useNavigate();
  const copy = useCopyDesignSystem(id);
  const [name, setName] = useState(`Copy of ${sourceName}`.slice(0, 100));
  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) copy.reset(); onOpenChange(o); }} title="Make a copy"
      description={`${release ? `Version ${release}` : "The current draft"} becomes a new design system that you own. Tokens, components, docs and assets are copied; people and history aren't.`}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); copy.mutate({ name: name.trim(), release }, { onSuccess: (ds) => { onOpenChange(false); toast(`Copied to "${ds.name}"`); nav(`/ds/${ds.id}`); } }); }}>
        <Field label="Name of the copy">{(i) => <Input id={i} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />}</Field>
        {copy.error && <p role="alert" className="text-sm text-red-600">{errText(copy.error)}</p>}
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={copy.isPending || !name.trim()}>Make a copy</Button></div>
      </form>
    </Modal>
  );
}
