import type { DocPageInput } from "@composa/api-client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { CodeEditor } from "../../../shared/CodeEditor.tsx";
import { Badge, Button, Field, Input } from "../../../shared/ui.tsx";
import { useUnsavedGuard } from "../../../shared/useUnsavedGuard.ts";

const schema = z.object({
  title: z.string().min(1, "Title is required").max(200),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/, "Lowercase letters, digits and dashes"),
  order: z.number({ error: "Enter a number" }).int(),
});

export function DocForm({ initial, onSave, onDirty, saving, readOnly }: { initial: DocPageInput; onSave: (d: DocPageInput) => void; onDirty: (dirty: boolean) => void; saving?: boolean; readOnly?: boolean }) {
  const [md, setMd] = useState(initial.markdown);
  const { register, handleSubmit, formState: { errors, isDirty } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { title: initial.title, slug: initial.slug, order: initial.order } });
  const dirty = isDirty || md !== initial.markdown;
  useUnsavedGuard(dirty, { saving, onDirty });
  const tooBig = md.length > 200_000;
  return (
    <form className="space-y-3" onSubmit={handleSubmit((v) => onSave({ ...v, markdown: md }))}>
      <div className="flex items-center gap-3"><Button type="submit" variant="primary" disabled={readOnly || saving || tooBig}>Save</Button>{dirty && <Badge tone="amber">Unsaved changes</Badge>}</div>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Title" error={errors.title?.message}>{(id) => <Input id={id} {...register("title")} />}</Field>
        <Field label="Slug" error={errors.slug?.message}>{(id) => <Input id={id} {...register("slug")} />}</Field>
        <Field label="Order" error={errors.order?.message}>{(id) => <Input id={id} type="number" {...register("order", { valueAsNumber: true })} />}</Field>
      </div>
      <CodeEditor label="Markdown" language="markdown" value={md} onChange={setMd} height={460} />
      {tooBig && <p role="alert" className="text-sm text-red-600">Markdown exceeds 200 KB</p>}
    </form>
  );
}
