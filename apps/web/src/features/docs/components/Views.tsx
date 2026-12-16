import { Link } from "react-router";
import { Markdown } from "../../../shared/Markdown.tsx";
import { Card } from "../../../shared/ui.tsx";

export interface DocView { slug: string; title: string; markdown: string; order: number }

export function DocList<D extends DocView>({ pages, hrefFor }: { pages: D[]; hrefFor: (d: D) => string }) {
  if (pages.length === 0) return <p className="text-sm text-neutral-500">No pages.</p>;
  return (
    <ul className="stagger space-y-3">
      {[...pages].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)).map((d) => (
        <li key={d.slug}><Card className="lift relative"><Link className="font-semibold after:absolute after:inset-0 after:rounded-xl hover:text-accent" to={hrefFor(d)}>{d.title}</Link> <span className="font-mono text-xs text-neutral-500">/{d.slug}</span></Card></li>
      ))}
    </ul>
  );
}

export function DocBody({ page }: { page: DocView }) {
  return <Card><Markdown>{page.markdown}</Markdown></Card>;
}
