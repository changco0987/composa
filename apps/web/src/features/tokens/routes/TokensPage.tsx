import { useParams } from "react-router";
import { useDraftTokens } from "../../../shared/api/hooks.ts";
import { ErrorBox, Loading, PageTitle } from "../../../shared/ui.tsx";
import { useSaveTokens } from "../api/queries.ts";
import { TokensEditor } from "../components/TokensEditor.tsx";

export function TokensPage() {
  const id = useParams().id!;
  const q = useDraftTokens(id);
  const save = useSaveTokens(id);
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  return (
    <div>
      <PageTitle>Tokens</PageTitle>
      <TokensEditor key={q.data.version} doc={q.data.document} saving={save.isPending}
        onSave={(document) => save.mutate({ document, version: q.data.version })} />
    </div>
  );
}
