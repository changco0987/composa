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
    <Card className="hover:border-accent">
      <Link to={`/ds/${ds.id}`} className="block">
        <h3 className="font-semibold">{ds.name}</h3>
        <p className="text-sm text-neutral-600 line-clamp-2">{ds.description}</p>
        <p className="mt-1 text-xs text-neutral-500">Owner: {ds.ownerName}</p>
        <div className="mt-2 flex flex-wrap gap-1.5"><StatusBadges ds={ds} /><Badge tone="blue">{ds.myRole}</Badge></div>
      </Link>
    </Card>
  );
}
