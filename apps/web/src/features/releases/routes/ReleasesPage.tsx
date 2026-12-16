import { useState } from "react";
import { Link, useParams } from "react-router";
import { useReleases } from "../../../shared/api/hooks.ts";
import { toast } from "../../../shared/toast.tsx";
import { Button, Card, ConfirmDialog, ErrorBox, Loading, PageTitle } from "../../../shared/ui.tsx";
import { useRestore } from "../api/queries.ts";
import { PublishDialog } from "../components/PublishDialog.tsx";

export function ReleasesPage() {
  const id = useParams().id!;
  const q = useReleases(id);
  const restore = useRestore(id);
  const [publishing, setPublishing] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <div>
      <PageTitle actions={<>
        <Link to={`/ds/${id}/compare`}><Button>Compare</Button></Link>
        <Button variant="primary" onClick={() => setPublishing(true)}>Publish</Button>
      </>}>Releases</PageTitle>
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
                  <Link to={`/ds/${id}/v/${r.number}/tokens`}><Button>View</Button></Link>
                  <Button onClick={() => setRestoring(r.number)}>Restore</Button>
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
