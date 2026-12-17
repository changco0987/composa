import { api } from "@composa/api-client";
import { countChanges, diffSnapshots, summarizeDiff } from "@composa/schemas";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useReleases } from "../../../shared/api/hooks.ts";
import { k } from "../../../shared/api/keys.ts";
import { ChangeList } from "../../../shared/ChangeList.tsx";
import { toast } from "../../../shared/toast.tsx";
import { Button, ErrorBox, Field, Loading, Modal, Textarea } from "../../../shared/ui.tsx";
import { usePublish } from "../api/queries.ts";

const schema = z.object({ notes: z.string().trim().min(1, "Release notes are required").max(5000) });

export function PublishDialog({ id, open, onOpenChange }: { id: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const publish = usePublish(id);
  const releases = useReleases(id);
  const latest = releases.data?.[0]?.number;
  const base = useQuery({ queryKey: k.release(id, latest ?? 0), queryFn: () => api.releases.get(id, latest!), enabled: open && latest != null, staleTime: Infinity });
  // Fresh draft each time the dialog opens: someone else may have edited since it was last loaded.
  const draft = useQuery({ queryKey: [...k.draft(id), "snapshot"], queryFn: () => api.draft.snapshot(id), enabled: open, staleTime: 0 });
  const ready = open && releases.isSuccess && draft.isSuccess && (latest == null || base.isSuccess);
  const diff = ready && latest != null ? diffSnapshots(base.data!.snapshot, draft.data!) : null;
  const changes = diff ? countChanges(diff) : 0;
  const nothingNew = diff != null && changes === 0;

  const { register, handleSubmit, reset, getValues, setValue, formState: { errors, dirtyFields } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { notes: "" } });
  const summary = diff && changes > 0 ? summarizeDiff(diff) : "";
  // Prefill the notes with the change list, but never overwrite what the person typed.
  useEffect(() => {
    if (open && summary && !dirtyFields.notes && getValues("notes") === "") setValue("notes", summary);
  }, [open, summary, dirtyFields.notes, getValues, setValue]);

  const loadError = releases.error ?? draft.error ?? (latest != null ? base.error : null);
  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }} title="Publish new version" description="Publishing freezes the current draft as an immutable release.">
      <form className="space-y-3" onSubmit={handleSubmit((v) => publish.mutate(v.notes, {
        onSuccess: (r) => { toast(`Published v${r.number}`); reset(); onOpenChange(false); },
      }))}>
        {loadError ? <ErrorBox error={loadError} /> : !ready ? <Loading label="Comparing with the last release…" /> : latest == null ? (
          <p className="text-sm text-neutral-600">This is the first release: everything in the draft is published as v1.</p>
        ) : nothingNew ? (
          <p role="status" className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm text-neutral-700">No changes since v{latest}. Edit the draft before publishing a new version.</p>
        ) : (
          <>
            <p className="text-sm text-neutral-700">{changes} change{changes === 1 ? "" : "s"} since v{latest}:</p>
            <ChangeList diff={diff!} />
          </>
        )}
        {!nothingNew && <Field label="Release notes" error={errors.notes?.message}>{(i) => <Textarea id={i} rows={5} {...register("notes")} />}</Field>}
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={publish.isPending || !ready || nothingNew}>Publish</Button></div>
      </form>
    </Modal>
  );
}
