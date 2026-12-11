import { ApiError } from "@composa/api-client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { z } from "zod";
import { Button, Field, Input, Modal, Textarea } from "../../../shared/ui.tsx";
import { useCreateDesignSystem, useImportDesignSystem } from "../api/queries.ts";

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

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const nav = useNavigate();
  const imp = useImportDesignSystem();
  const [file, setFile] = useState<File | null>(null);
  const err = imp.error instanceof ApiError ? (imp.error.problem?.detail ?? imp.error.message) : imp.error?.message;
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Import design system" description="Upload a .zip with tokens.json, components/ and docs.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (file) imp.mutate(file, { onSuccess: (ds) => nav(`/ds/${ds.id}`) }); }}>
        <Field label="Zip file">{(id) => <Input id={id} type="file" accept=".zip,application/zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}</Field>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={!file || imp.isPending}>Import</Button></div>
      </form>
    </Modal>
  );
}
