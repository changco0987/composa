import { FileUp } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";
import { useArchived, useDraftTokens } from "../../../shared/api/hooks.ts";
import { Button, ErrorBox, Loading, PageTitle } from "../../../shared/ui.tsx";
import { useEditBase } from "../../../shared/useEditBase.ts";
import { useSaveTokens } from "../api/queries.ts";
import { ImportTokensDialog } from "../components/ImportTokensDialog.tsx";
import { TokensEditor } from "../components/TokensEditor.tsx";

export function TokensPage() {
  const id = useParams().id!;
  const q = useDraftTokens(id);
  const { base, key, setDirty, release, saved } = useEditBase(q.data);
  const save = useSaveTokens(id, { saved, release });
  const [importing, setImporting] = useState(false);
  const archived = useArchived();
  if (q.isLoading) return <Loading />;
  if (!q.data || !base) return <ErrorBox error={q.error} />;
  return (
    <div>
      <PageTitle actions={<Button disabled={archived} onClick={() => setImporting(true)}><FileUp size={14} />Import tokens</Button>}>Tokens</PageTitle>
      <ImportTokensDialog id={id} doc={q.data.document} version={q.data.version} release={release} open={importing} onOpenChange={setImporting} />
      <TokensEditor key={key} doc={base.document} readOnly={archived} saving={save.isPending} onDirty={setDirty}
        onSave={(document) => save.mutate({ document, version: base.version })} />
    </div>
  );
}
