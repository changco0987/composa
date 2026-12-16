import { Plus, Upload } from "lucide-react";
import { useState } from "react";
import { Button, ErrorBox, Loading, PageTitle } from "../../../shared/ui.tsx";
import { useDesignSystems } from "../api/queries.ts";
import { DesignSystemCard } from "../components/DesignSystemCard.tsx";
import { CreateDialog, ImportDialog } from "../components/dialogs.tsx";

function Section({ title, scope }: { title: string; scope: "mine" | "shared" }) {
  const q = useDesignSystems(scope);
  return (
    <section aria-label={title} className="mb-10">
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">{title}</h2>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : q.data!.length === 0 ? (
        <p className="text-sm text-neutral-500">{scope === "mine" ? "You have no design systems yet." : "Nothing has been shared with you."}</p>
      ) : (
        <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{q.data!.map((d) => <DesignSystemCard key={d.id} ds={d} />)}</div>
      )}
    </section>
  );
}

export function HomePage() {
  const [dlg, setDlg] = useState<"create" | "import" | null>(null);
  return (
    <div>
      <PageTitle actions={<>
        <Button onClick={() => setDlg("import")}><Upload size={14} />Import</Button>
        <Button variant="primary" onClick={() => setDlg("create")}><Plus size={14} />New design system</Button>
      </>}>Design systems</PageTitle>
      <Section title="My design systems" scope="mine" />
      <Section title="Shared with me" scope="shared" />
      <CreateDialog open={dlg === "create"} onOpenChange={(o) => !o && setDlg(null)} />
      <ImportDialog open={dlg === "import"} onOpenChange={(o) => !o && setDlg(null)} />
    </div>
  );
}
