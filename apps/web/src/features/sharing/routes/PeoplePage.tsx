import { useParams } from "react-router";
import { useDesignSystem, useMe } from "../../../shared/api/hooks.ts";
import { Avatar } from "../../../shared/Avatar.tsx";
import { Card, ErrorBox, Loading, PageTitle } from "../../../shared/ui.tsx";
import { useMembers } from "../api/queries.ts";

const ROLE = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;

/** Read-only list of everyone in the design system, for everyone who can read it but not manage sharing. Readers get no emails. */
export function PeoplePage() {
  const id = useParams().id!;
  const ds = useDesignSystem(id);
  const members = useMembers(id);
  const me = useMe();
  if (ds.isLoading || members.isLoading) return <Loading />;
  if (ds.error || members.error || !ds.data) return <ErrorBox error={ds.error ?? members.error} />;
  const d = ds.data;
  const people = [
    { userId: d.ownerId, displayName: d.ownerName, email: null as string | null, role: "owner" as const, avatarVersion: d.ownerAvatarVersion },
    ...members.data!.map((m) => ({ ...m, email: m.email as string | null })),
  ];
  return (
    <div className="max-w-3xl">
      <PageTitle>People</PageTitle>
      <p className="-mt-2 mb-4 text-sm text-neutral-600">{people.length} {people.length === 1 ? "person has" : "people have"} access. Only the owner can add or remove people.</p>
      <Card>
        <ul aria-label="People in this design system" className="divide-y divide-neutral-200">
          {people.map((p) => (
            <li key={p.userId} className="flex items-center gap-3 py-2.5">
              <Avatar userId={p.userId} name={p.displayName} version={p.avatarVersion} size={36} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium">{p.displayName}{p.userId === me.data?.id && <span className="font-normal text-neutral-500"> (you)</span>}</p>
                {p.email && <p className="truncate text-neutral-500">{p.email}</p>}
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${p.role === "owner" ? "bg-amber-100 text-amber-900" : p.role === "editor" ? "bg-blue-100 text-blue-900" : "bg-neutral-100 text-neutral-700"}`}>{ROLE[p.role]}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
