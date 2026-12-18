import { api } from "@composa/api-client";
import { DIFF_SECTIONS, diffSnapshots, type Diff, type Snapshot } from "@composa/schemas";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { useReleases } from "../../../shared/api/hooks.ts";
import { k } from "../../../shared/api/keys.ts";
import { Card, ErrorBox, Field, Loading, PageTitle, Select } from "../../../shared/ui.tsx";

function useSide(id: string, v: string) {
  return useQuery({
    queryKey: v === "draft" ? [...k.draft(id), "snapshot"] : k.release(id, Number(v)),
    queryFn: async (): Promise<Snapshot> => (v === "draft" ? api.draft.snapshot(id) : (await api.releases.get(id, Number(v))).snapshot),
    enabled: v !== "",
  });
}

function DiffList({ title, d }: { title: string; d: Diff }) {
  const rows: [string, string[], string][] = [["Added", d.added, "text-green-700"], ["Removed", d.removed, "text-red-700"], ["Changed", d.changed, "text-amber-700"]];
  const none = rows.every(([, xs]) => xs.length === 0);
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {none ? <p className="text-sm text-neutral-500">No differences.</p> : rows.map(([label, xs, cls]) => xs.length > 0 && (
        <div key={label} className="mb-2">
          <h3 className={`text-sm font-medium ${cls}`}>{label} ({xs.length})</h3>
          <ul className="list-disc pl-6 text-sm">{xs.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      ))}
    </Card>
  );
}

export function ComparePage() {
  const id = useParams().id!;
  const rel = useReleases(id);
  const latest = rel.data?.[0]?.number;
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState("draft");
  const from = a ?? (latest != null ? String(latest) : "draft");
  const sa = useSide(id, from), sb = useSide(id, b);
  if (rel.isLoading) return <Loading />;
  if (rel.error) return <ErrorBox error={rel.error} />;
  const opts = [<option key="draft" value="draft">Draft</option>, ...rel.data!.map((r) => <option key={r.number} value={String(r.number)}>v{r.number}</option>)];
  const diff = sa.data && sb.data ? diffSnapshots(sa.data, sb.data) : null;
  return (
    <div>
      <PageTitle back={{ to: `/ds/${id}/releases`, label: "Releases" }}>Compare</PageTitle>
      <div className="mb-4 flex flex-wrap gap-4">
        <Field label="From">{(i) => <Select id={i} value={from} onChange={(e) => setA(e.target.value)}>{opts}</Select>}</Field>
        <Field label="To">{(i) => <Select id={i} value={b} onChange={(e) => setB(e.target.value)}>{opts}</Select>}</Field>
      </div>
      {(sa.error || sb.error) && <ErrorBox error={sa.error ?? sb.error} />}
      {!diff ? <Loading /> : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {DIFF_SECTIONS.map(([key, title]) => <DiffList key={key} title={title} d={diff[key]} />)}
        </div>
      )}
    </div>
  );
}
