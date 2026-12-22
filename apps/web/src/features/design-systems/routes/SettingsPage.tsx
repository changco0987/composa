import { api, ApiError } from "@composa/api-client";
import { countChanges, diffSnapshots, type Snapshot } from "@composa/schemas";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { z } from "zod";
import { useDesignSystem } from "../../../shared/api/hooks.ts";
import { ChangeList } from "../../../shared/ChangeList.tsx";
import { Dropzone } from "../../../shared/Dropzone.tsx";
import { toast } from "../../../shared/toast.tsx";
import { Button, Card, ConfirmDialog, ErrorBox, Field, Input, Loading, Modal, PageTitle, Textarea } from "../../../shared/ui.tsx";
import { useDeleteDesignSystem, useImportIntoDraft, useSetArchived, useUpdateDesignSystem } from "../api/queries.ts";

const errText = (e: unknown) => (e instanceof ApiError ? (e.problem?.detail ?? e.message) : e instanceof Error ? e.message : null);

/** Replace the whole draft from a zip, after seeing exactly what would change. Published versions are untouched. */
function ReplaceFromZip({ id, readOnly }: { id: string; readOnly: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Preview = what the zip holds, compared with the draft as it is right now (name and description are kept).
  const preview = useMutation({
    mutationFn: async (f: File) => {
      // The summary is read first: if the draft changes while we compare, the server sees a newer time and refuses.
      const summary = await api.designSystems.get(id);
      const [p, draft] = await Promise.all([api.designSystems.importPreview(f), api.draft.snapshot(id)]);
      const next = { ...(p.snapshot as unknown as Snapshot), name: draft.name, description: draft.description } as Snapshot;
      return { file: f, draftChangedAt: summary.updatedAt, diff: diffSnapshots(draft as unknown as Snapshot, next), ignored: p.ignored };
    },
  });
  const replace = useImportIntoDraft(id);
  const changes = preview.data ? countChanges(preview.data.diff) : 0;
  const choose = (f: File) => { setFile(f); replace.reset(); preview.mutate(f); };
  return (
    <Card>
      <section aria-label="Replace draft from zip" className="space-y-3">
        <h2 className="font-semibold">Replace draft from zip</h2>
        <p className="text-sm text-neutral-600">Swap the whole draft (tokens, components, styles, docs and assets) for a zip's content. The name, description, people and published versions stay. You'll see the changes first; to undo, restore a published version.</p>
        <Dropzone label="Choose a zip" hint="or drop it here, up to 20 MB" accept=".zip,application/zip" file={file} onFile={choose} disabled={readOnly || preview.isPending || replace.isPending} />
        {preview.isPending && <Loading label="Comparing with the draft…" />}
        {preview.data && (changes === 0
          ? <p role="status" className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm">This zip matches the draft. Nothing would change.</p>
          : <><p className="text-sm">{changes} change{changes === 1 ? "" : "s"} to the draft:</p><ChangeList diff={preview.data.diff} label="Changes the import would make" /></>)}
        {preview.data && preview.data.ignored.length > 0 && <p className="text-xs text-amber-900">{preview.data.ignored.length} file{preview.data.ignored.length === 1 ? "" : "s"} in the zip will be left out: {preview.data.ignored.slice(0, 5).join(", ")}{preview.data.ignored.length > 5 ? "…" : ""}</p>}
        {(preview.error || replace.error) && <p role="alert" className="text-sm text-red-600">{errText(preview.error ?? replace.error)}</p>}
        <Button variant="danger" disabled={readOnly || !preview.data || changes === 0 || replace.isPending} onClick={() => setConfirming(true)}>Replace draft…</Button>
        <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="Replace the draft?" confirmLabel="Replace draft" danger busy={replace.isPending}
          description={`The draft's ${changes} change${changes === 1 ? "" : "s"} shown will be applied for everyone working on it. Unpublished work that isn't in the zip will be lost.`}
          onConfirm={() => replace.mutate({ file: preview.data!.file, draftChangedAt: preview.data!.draftChangedAt }, { onSuccess: () => { toast("Draft replaced from zip"); setConfirming(false); setFile(null); preview.reset(); }, onError: () => setConfirming(false) })} />
      </section>
    </Card>
  );
}

const schema = z.object({ name: z.string().trim().min(1, "Name is required").max(100), description: z.string().max(500) });

export function SettingsPage() {
  const id = useParams().id!;
  const nav = useNavigate();
  const q = useDesignSystem(id);
  const update = useUpdateDesignSystem(id);
  const del = useDeleteDesignSystem(id);
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState("");
  const archive = useSetArchived(id);
  const { register, handleSubmit, reset, formState: { errors, isDirty } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { name: "", description: "" } });
  useEffect(() => { if (q.data) reset({ name: q.data.name, description: q.data.description }); }, [q.data, reset]);
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const ds = q.data;
  const archived = !!ds.archivedAt;
  return (
    <div className="max-w-xl space-y-6">
      <PageTitle>Settings</PageTitle>
      <Card>
        <form className="space-y-3" onSubmit={handleSubmit((v) => update.mutate({ ...v, version: ds.version }))}>
          <fieldset disabled={archived} className="m-0 min-w-0 space-y-3 border-0 p-0">
          <Field label="Name" error={errors.name?.message}>{(i) => <Input id={i} {...register("name")} />}</Field>
          <Field label="Description" error={errors.description?.message}>{(i) => <Textarea id={i} rows={3} {...register("description")} />}</Field>
          <Button type="submit" variant="primary" disabled={!isDirty || update.isPending}>Save</Button>
          </fieldset>
        </form>
      </Card>
      <ReplaceFromZip id={id} readOnly={archived} />
      {ds.myRole === "owner" && (
        <Card>
          <section aria-label="Archive">
            {archived ? <>
              <h2 className="font-semibold">Restore from archive</h2>
              <p className="my-2 text-sm text-neutral-600">Archived on {new Date(ds.archivedAt!).toLocaleDateString()}. Restoring makes it editable again and puts it back in everyone's lists.</p>
              <Button variant="primary" disabled={archive.isPending} onClick={() => archive.mutate(false, { onSuccess: () => toast("Restored from the archive") })}>Restore</Button>
            </> : <>
              <h2 className="font-semibold">Archive design system</h2>
              <p className="my-2 text-sm text-neutral-600">Moves it to the Archived list on the home page and makes it read-only for everyone, including you. It leaves the public feed. Nothing is deleted, and you can restore it at any time.</p>
              <Button disabled={archive.isPending} onClick={() => archive.mutate(true, { onSuccess: () => toast("Archived. It's read-only until you restore it") })}>Archive</Button>
            </>}
          </section>
        </Card>
      )}
      {ds.myRole === "owner" && (
        <Card className="border-red-200">
          <h2 className="font-semibold text-red-800">Delete design system</h2>
          <p className="my-2 text-sm text-neutral-600">This removes the draft, all releases and assets permanently.</p>
          <Button variant="danger" onClick={() => setConfirm(true)}>Delete…</Button>
          <Modal open={confirm} onOpenChange={setConfirm} title="Delete design system" description={`Type "${ds.name}" to confirm.`}>
            <Field label="Design system name">{(i) => <Input id={i} value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field>
            <div className="mt-3 flex justify-end">
              <Button variant="danger" disabled={typed !== ds.name || del.isPending} onClick={() => del.mutate(undefined, { onSuccess: () => nav("/") })}>Delete permanently</Button>
            </div>
          </Modal>
        </Card>
      )}
    </div>
  );
}
