import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { z } from "zod";
import { useDesignSystem } from "../../../shared/api/hooks.ts";
import { Button, Card, ErrorBox, Field, Input, Loading, Modal, PageTitle, Textarea } from "../../../shared/ui.tsx";
import { useDeleteDesignSystem, useUpdateDesignSystem } from "../api/queries.ts";

const schema = z.object({ name: z.string().trim().min(1, "Name is required").max(100), description: z.string().max(500) });

export function SettingsPage() {
  const id = useParams().id!;
  const nav = useNavigate();
  const q = useDesignSystem(id);
  const update = useUpdateDesignSystem(id);
  const del = useDeleteDesignSystem(id);
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState("");
  const { register, handleSubmit, reset, formState: { errors, isDirty } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { name: "", description: "" } });
  useEffect(() => { if (q.data) reset({ name: q.data.name, description: q.data.description }); }, [q.data, reset]);
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const ds = q.data;
  return (
    <div className="max-w-xl space-y-6">
      <PageTitle>Settings</PageTitle>
      <Card>
        <form className="space-y-3" onSubmit={handleSubmit((v) => update.mutate({ ...v, version: ds.version }))}>
          <Field label="Name" error={errors.name?.message}>{(i) => <Input id={i} {...register("name")} />}</Field>
          <Field label="Description" error={errors.description?.message}>{(i) => <Textarea id={i} rows={3} {...register("description")} />}</Field>
          <Button type="submit" variant="primary" disabled={!isDirty || update.isPending}>Save</Button>
        </form>
      </Card>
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
