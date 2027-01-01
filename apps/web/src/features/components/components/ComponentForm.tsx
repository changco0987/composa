import type { ComponentInput } from "@composa/api-client";
import { cssVariables, type TokenDocument } from "@composa/schemas";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { CodeEditor } from "../../../shared/CodeEditor.tsx";
import { classNamesIn, type EditorHints } from "../../../shared/editorHints.ts";
import { PreviewFrame } from "../../../shared/PreviewFrame.tsx";
import { Badge, Button, Field, Input } from "../../../shared/ui.tsx";
import { useUnsavedGuard } from "../../../shared/useUnsavedGuard.ts";

const schema = z.object({
  name: z.string().regex(/^[A-Za-z0-9 _-]{1,100}$/, "1–100 letters, digits, space, _ or -"),
  group: z.string().min(1, "Group is required").max(100),
  subtitle: z.string().max(200),
  height: z.number({ error: "Enter a number" }).int().min(40, "Min 40").max(2000, "Max 2000"),
});
type Fields = z.infer<typeof schema>;

export function ComponentForm({ initial, doc, styles, onSave, onDirty, saving, readOnly }: { initial: ComponentInput; doc: TokenDocument; styles: string; onSave: (c: ComponentInput) => void; onDirty: (dirty: boolean) => void; saving?: boolean; readOnly?: boolean }) {
  const [html, setHtml] = useState(initial.previewHtml);
  const hints = useMemo<EditorHints>(() => ({ variables: cssVariables(doc), classes: classNamesIn(styles) }), [doc, styles]);
  const [readme, setReadme] = useState(initial.readme);
  const form = useForm<Fields>({ resolver: zodResolver(schema), defaultValues: { name: initial.name, group: initial.group, subtitle: initial.subtitle ?? "", height: initial.height } });
  const { register, handleSubmit, watch, formState: { errors, isDirty } } = form;
  const dirty = isDirty || html !== initial.previewHtml || readme !== initial.readme;
  useUnsavedGuard(dirty, { saving, onDirty });
  const height = watch("height");
  const htmlTooBig = html.length > 200_000, readmeTooBig = readme.length > 100_000;
  return (
    <form className="space-y-4" onSubmit={handleSubmit((v) => onSave({ ...v, subtitle: v.subtitle || null, previewHtml: html, readme }))}>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={readOnly || saving || htmlTooBig || readmeTooBig}>Save</Button>
        {dirty && <Badge tone="amber">Unsaved changes</Badge>}
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Name" error={errors.name?.message}>{(id) => <Input id={id} {...register("name")} />}</Field>
        <Field label="Group" error={errors.group?.message}>{(id) => <Input id={id} {...register("group")} />}</Field>
        <Field label="Subtitle" error={errors.subtitle?.message}>{(id) => <Input id={id} {...register("subtitle")} />}</Field>
        <Field label="Preview height (px)" error={errors.height?.message}>{(id) => <Input id={id} type="number" {...register("height", { valueAsNumber: true })} />}</Field>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div><h3 className="mb-1 text-sm font-medium">Preview HTML</h3><CodeEditor label="Preview HTML" language="html" value={html} onChange={setHtml} hints={hints} />{htmlTooBig && <p role="alert" className="text-sm text-red-600">Preview HTML exceeds 200 KB</p>}</div>
        <div><h3 className="mb-1 text-sm font-medium">README (Markdown)</h3><CodeEditor label="README" language="markdown" value={readme} onChange={setReadme} />{readmeTooBig && <p role="alert" className="text-sm text-red-600">README exceeds 100 KB</p>}</div>
      </div>
      <PreviewFrame title="Live preview" doc={doc} styles={styles} previewHtml={html} height={Number.isFinite(height) ? Math.min(Math.max(height, 40), 2000) : 160} />
    </form>
  );
}
