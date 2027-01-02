import { useState } from "react";
import { Link, useParams } from "react-router";
import { useArchived, useReleases } from "../../../shared/api/hooks.ts";
import { toast } from "../../../shared/toast.tsx";
import { Button, Card, ConfirmDialog, ErrorBox, Loading, HowTo, PageTitle, buttonClass } from "../../../shared/ui.tsx";
import { useRestore } from "../api/queries.ts";
import { PublishDialog } from "../components/PublishDialog.tsx";

export function ReleasesPage() {
  const id = useParams().id!;
  const q = useReleases(id);
  const restore = useRestore(id);
  const [publishing, setPublishing] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);
  const archived = useArchived();
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <div>
      <PageTitle actions={<>
        <Link to={`/ds/${id}/compare`} className={buttonClass()}>Compare</Link>
        <Button variant="primary" disabled={archived} onClick={() => setPublishing(true)}>Publish</Button>
      </>}>Releases</PageTitle>
      <HowTo>
        <ul>
          <li>You work in a <strong>draft</strong>, which only you and your editors see. <strong>Publish</strong> saves a numbered, read-only release (v1, v2, …) of the tokens, components, docs and assets, and shows the changes first.</li>
          <li>Viewers, and everyone if the design system is shared with all signed-in users, see the published releases, never the draft.</li>
          <li><strong>View</strong> opens a release as it was published. <strong>Compare</strong> shows what changed between two releases, or between a release and the draft.</li>
          <li><strong>Restore</strong> copies a release back into the draft, replacing what's there. Releases themselves never change.</li>
        </ul>
      </HowTo>
      {q.data!.length === 0 ? <p className="text-sm text-neutral-500">Nothing published yet.</p> : (
        <ul className="stagger space-y-3">
          {q.data!.map((r) => (
            <li key={r.number}>
              <Card className="lift flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold">v{r.number} <span className="text-sm font-normal text-neutral-500">by {r.publishedByName}, {new Date(r.publishedAt).toLocaleString()}</span></p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-neutral-600">{r.notes}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Link to={`/ds/${id}/v/${r.number}/tokens`} className={buttonClass()}>View</Link>
                  <Button disabled={archived} onClick={() => setRestoring(r.number)}>Restore</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <PublishDialog id={id} open={publishing} onOpenChange={setPublishing} />
      <ConfirmDialog open={restoring != null} onOpenChange={(o) => !o && setRestoring(null)} title={`Restore v${restoring}`} confirmLabel="Restore" busy={restore.isPending}
        description="This replaces the whole draft (tokens, components, docs, assets) with this version. Unpublished draft changes will be lost."
        onConfirm={() => restore.mutate(restoring!, { onSuccess: () => { toast(`Draft restored from v${restoring}`); setRestoring(null); } })} />
    </div>
  );
}
