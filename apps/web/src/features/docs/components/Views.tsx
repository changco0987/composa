import { Link } from "react-router";
import { Markdown } from "../../../shared/Markdown.tsx";
import { Card } from "../../../shared/ui.tsx";

export interface DocView { slug: string; title: string; markdown: string; order: number }

export function DocList<D extends DocView>({ pages, hrefFor }: { pages: D[]; hrefFor: (d: D) => string }) {
  if (pages.length === 0) return <p className="text-sm text-neutral-500">No pages.</p>;
  return (
    <ul className="space-y-2">
      {[...pages].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)).map((d) => (
        <li key={d.slug}><Card><Link className="font-medium text-accent hover:underline" to={hrefFor(d)}>{d.title}</Link> <span className="text-xs text-neutral-500">/{d.slug}</span></Card></li>
      ))}
    </ul>
  );
}

export function DocBody({ page }: { page: DocView }) {
  return <Card><Markdown>{page.markdown}</Markdown></Card>;
}
