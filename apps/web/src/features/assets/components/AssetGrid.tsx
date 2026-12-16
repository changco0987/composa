import { Trash2 } from "lucide-react";
import { Button, Card } from "../../../shared/ui.tsx";

export interface AssetView { group: string; fileName: string; contentType: string; size: number; sha256: string }

/** Thumbnails are <img> elements pointing at the content URL; SVG markup is never inlined. */
export function AssetGrid<A extends AssetView>({ assets, urlFor, onDelete }: { assets: A[]; urlFor: (a: A) => string; onDelete?: (a: A) => void }) {
  if (assets.length === 0) return <p className="text-sm text-neutral-500">No assets.</p>;
  const groups = new Map<string, A[]>();
  for (const a of assets) groups.set(a.group, [...(groups.get(a.group) ?? []), a]);
  return (
    <div className="space-y-6">
      {[...groups].map(([group, items]) => (
        <section key={group} aria-label={group}>
          <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">{group}</h2>
          <div className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {items.map((a) => (
              <Card key={a.sha256 + a.fileName} className="lift flex flex-col items-center gap-2 p-3 sm:p-3">
                {a.contentType.startsWith("image/")
                  ? <img src={urlFor(a)} alt={a.fileName} className="h-24 w-full object-contain" />
                  : <div className="flex h-24 w-full items-center justify-center text-sm text-neutral-500">{a.contentType}</div>}
                <p className="w-full truncate text-center text-xs" title={a.fileName}>{a.fileName}</p>
                <p className="text-xs text-neutral-500">{(a.size / 1024).toFixed(1)} KB</p>
                {onDelete && <Button variant="ghost" aria-label={`Delete ${a.fileName}`} onClick={() => onDelete(a)}><Trash2 size={14} /></Button>}
              </Card>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
