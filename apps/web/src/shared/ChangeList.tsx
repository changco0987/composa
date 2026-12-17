import { DIFF_SECTIONS, type Diff, type SnapshotDiff } from "@composa/schemas";

const KINDS = [["added", "+", "text-green-700", "Added"], ["changed", "~", "text-amber-700", "Changed"], ["removed", "−", "text-red-700", "Removed"]] as const;

const hasChanges = (d: Diff) => d.added.length + d.changed.length + d.removed.length > 0;

/** A snapshot diff, section by section: what publishing or an import would change. */
export function ChangeList({ diff, label = "Changes since the last release" }: { diff: SnapshotDiff; label?: string }) {
  return (
    <div className="max-h-56 space-y-3 overflow-auto rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm" aria-label={label} role="region" tabIndex={0}>
      {DIFF_SECTIONS.filter(([key]) => hasChanges(diff[key])).map(([key, label]) => (
        <div key={key}>
          <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">{label}</h3>
          <ul className="space-y-0.5">
            {KINDS.flatMap(([kind, sign, cls, word]) => diff[key][kind].map((name) => (
              <li key={kind + name} className="flex gap-2"><span aria-hidden className={`w-3 font-mono font-semibold ${cls}`}>{sign}</span><span className="sr-only">{word}: </span><span className="break-all">{name}</span></li>
            )))}
          </ul>
        </div>
      ))}
    </div>
  );
}

