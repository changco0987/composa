import { api } from "@composa/api-client";
import { useRef, useState } from "react";
import { useParams } from "react-router";
import { useArchived } from "../../../shared/api/hooks.ts";
import { handleMutationError } from "../../../shared/errors.ts";
import { Button, Card, ErrorBox, Field, Input, Loading, HowTo, PageTitle } from "../../../shared/ui.tsx";
import { useAssets, useDeleteAsset, useUploadAsset } from "../api/queries.ts";
import { AssetGrid } from "../components/AssetGrid.tsx";

export function AssetsPage() {
  const id = useParams().id!;
  const q = useAssets(id);
  const upload = useUploadAsset(id);
  const del = useDeleteAsset(id);
  const [group, setGroup] = useState("Logos");
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const archived = useArchived();
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <div>
      <PageTitle>Assets</PageTitle>
      <HowTo>
        <p>Store the design system's files here: logos and icons (SVG, PNG, JPEG, WebP, GIF) and fonts (WOFF2). Choose a file, give it a <strong>Group</strong> such as Logos or Icons, then click <strong>Upload</strong>.</p>
        <p>Assets are included in releases and in exported zips. Deleting one from the draft doesn't remove it from releases that were already published.</p>
      </HowTo>
      <Card className="mb-6">
        <fieldset disabled={archived} className="m-0 min-w-0 border-0 p-0">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => {
          e.preventDefault();
          if (file) upload.mutate({ file, group }, { onSuccess: () => { setFile(null); if (fileRef.current) fileRef.current.value = ""; }, onError: (err) => handleMutationError(err) });
        }}>
          <Field label="File">{(i) => <Input id={i} ref={fileRef} type="file" accept="image/svg+xml,image/png,image/jpeg,image/webp,image/gif,font/woff2,.woff2" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}</Field>
          <Field label="Group">{(i) => <Input id={i} value={group} onChange={(e) => setGroup(e.target.value)} />}</Field>
          <Button type="submit" variant="primary" disabled={!file || !group.trim() || upload.isPending}>Upload</Button>
        </form>
        </fieldset>
      </Card>
      <AssetGrid assets={q.data!} urlFor={(a) => api.draft.assetUrl(id, a.id)}
        onDelete={archived ? undefined : (a) => confirm(`Delete ${a.fileName}? Published versions keep their copy.`) && del.mutate(a.id, { onError: (err) => handleMutationError(err) })} />
    </div>
  );
}
