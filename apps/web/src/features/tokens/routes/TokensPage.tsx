import { FileUp } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";
import { useArchived, useDraftTokens } from "../../../shared/api/hooks.ts";
import { Button, ErrorBox, Loading, PageTitle } from "../../../shared/ui.tsx";
import { useSaveTokens } from "../api/queries.ts";
import { ImportTokensDialog } from "../components/ImportTokensDialog.tsx";
import { TokensEditor } from "../components/TokensEditor.tsx";

export function TokensPage() {
  const id = useParams().id!;
  const q = useDraftTokens(id);
  const save = useSaveTokens(id);
  const [importing, setImporting] = useState(false);
  const archived = useArchived();
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  return (
    <div>
      <PageTitle actions={<Button disabled={archived} onClick={() => setImporting(true)}><FileUp size={14} />Import tokens</Button>}>Tokens</PageTitle>
      <ImportTokensDialog id={id} doc={q.data.document} version={q.data.version} open={importing} onOpenChange={setImporting} />
      <TokensEditor key={q.data.version} doc={q.data.document} readOnly={archived} saving={save.isPending}
        onSave={(document) => save.mutate({ document, version: q.data.version })} />
    </div>
  );
}
