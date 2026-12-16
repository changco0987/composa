import type { TokenDocument } from "@composa/schemas";
import { Link } from "react-router";
import { Markdown } from "../../../shared/Markdown.tsx";
import { PreviewFrame } from "../../../shared/PreviewFrame.tsx";
import { Card } from "../../../shared/ui.tsx";

export interface ComponentView { name: string; group: string; subtitle?: string | null; height: number; readme: string; previewHtml: string }

/** Presentational: used by the draft workspace and the read-only release viewer. */
export function ComponentCatalog<C extends ComponentView>({ components, doc, styles, hrefFor }: { components: C[]; doc: TokenDocument; styles: string; hrefFor: (c: C) => string }) {
  if (components.length === 0) return <p className="text-sm text-neutral-500">No components.</p>;
  const groups = new Map<string, C[]>();
  for (const c of components) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
  return (
    <div className="space-y-6">
      {[...groups].map(([group, items]) => (
        <section key={group} aria-label={group}>
          <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">{group}</h2>
          <div className="stagger grid gap-4">
            {items.map((c) => (
              <Card key={c.name} className="lift">
                <Link to={hrefFor(c)} className="mb-3 block"><span className="font-semibold transition-colors hover:text-accent">{c.name}</span>{c.subtitle && <span className="ml-2 text-sm text-neutral-500">{c.subtitle}</span>}</Link>
                <PreviewFrame title={`Preview of ${c.name}`} doc={doc} styles={styles} previewHtml={c.previewHtml} height={c.height} />
              </Card>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function ComponentDetailView({ component: c, doc, styles }: { component: ComponentView; doc: TokenDocument; styles: string }) {
  return (
    <div className="space-y-4">
      <PreviewFrame title={`Preview of ${c.name}`} doc={doc} styles={styles} previewHtml={c.previewHtml} height={c.height} />
      {c.readme ? <Card><Markdown>{c.readme}</Markdown></Card> : <p className="text-sm text-neutral-500">No README.</p>}
    </div>
  );
}
