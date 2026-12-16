import type { DesignSystemSummary } from "@composa/api-client";
import { Link } from "react-router";
import { Badge, Card } from "../../../shared/ui.tsx";

export function StatusBadges({ ds }: { ds: DesignSystemSummary }) {
  return (
    <>
      {ds.latestRelease == null ? <Badge>Draft</Badge> : <Badge tone="green">Published v{ds.latestRelease}</Badge>}
      {ds.hasUnpublishedChanges && ds.latestRelease != null && <Badge tone="amber">Unpublished changes</Badge>}
    </>
  );
}

export function DesignSystemCard({ ds }: { ds: DesignSystemSummary }) {
  return (
    <Card className="lift group relative flex h-full flex-col">
      <Link to={`/ds/${ds.id}`} className="flex flex-1 flex-col after:absolute after:inset-0 after:rounded-xl">
        <h3 className="text-lg font-semibold leading-snug transition-colors group-hover:text-accent">{ds.name}</h3>
        <p className="mt-1 line-clamp-2 text-sm text-neutral-600">{ds.description}</p>
        <p className="mt-auto pt-4 text-xs text-neutral-500">Owner: {ds.ownerName}</p>
        <div className="mt-2 flex flex-wrap gap-1.5"><StatusBadges ds={ds} /><Badge tone="blue">{ds.myRole}</Badge></div>
      </Link>
    </Card>
  );
}
