import { AlertTriangle } from "lucide-react";

/** What an import found: counts per kind, and anything it had to leave out. */
export function ImportSummary({ title, counts, leftOut, leftOutTitle }: {
  title: string; counts: [string, number][]; leftOut: string[]; leftOutTitle: string;
}) {
  return (
    <div className="animate-fade space-y-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm" role="region" aria-label="Import preview">
      <p className="font-medium">{title}</p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-neutral-700">
        {counts.map(([label, n]) => <li key={label}><span className="font-semibold tabular-nums">{n}</span> {label}</li>)}
      </ul>
      {leftOut.length > 0 && (
        <details className="text-amber-900">
          <summary className="flex cursor-pointer items-center gap-1.5"><AlertTriangle size={14} aria-hidden />{leftOutTitle} ({leftOut.length})</summary>
          <ul className="mt-1 max-h-32 list-disc overflow-auto pl-6 text-xs">{leftOut.map((x) => <li key={x} className="break-all">{x}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
