import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { toast } from "../../../shared/toast.tsx";
import { Button, Field, Modal, Textarea } from "../../../shared/ui.tsx";
import { usePublish } from "../api/queries.ts";

const schema = z.object({ notes: z.string().trim().min(1, "Release notes are required").max(5000) });

export function PublishDialog({ id, open, onOpenChange }: { id: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const publish = usePublish(id);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { notes: "" } });
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Publish new version" description="Publishing freezes the current draft as an immutable release.">
      <form className="space-y-3" onSubmit={handleSubmit((v) => publish.mutate(v.notes, {
        onSuccess: (r) => { toast(`Published v${r.number}`); reset(); onOpenChange(false); },
      }))}>
        <Field label="Release notes" error={errors.notes?.message}>{(i) => <Textarea id={i} rows={5} {...register("notes")} />}</Field>
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={publish.isPending}>Publish</Button></div>
      </form>
    </Modal>
  );
}
