import type { MemberDto, MemberRole } from "@composa/api-client";
import { Crown, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { useDesignSystem } from "../../../shared/api/hooks.ts";
import { Avatar } from "../../../shared/Avatar.tsx";
import { toast } from "../../../shared/toast.tsx";
import { Button, Card, ConfirmDialog, ErrorBox, Field, Input, Loading, HowTo, PageTitle, Select } from "../../../shared/ui.tsx";
import { useMembers, useRemoveMember, useSetMember, useSetVisibility, useTransferOwnership, useUserSearch } from "../api/queries.ts";

function AddPerson({ id, existing }: { id: string; existing: Set<string> }) {
  const [text, setText] = useState("");
  const [debounced, setDebounced] = useState("");
  const [role, setRole] = useState<MemberRole>("viewer");
  const setMember = useSetMember(id);
  useEffect(() => { const t = setTimeout(() => setDebounced(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const results = useUserSearch(debounced);
  const list = (results.data ?? []).filter((u) => !existing.has(u.id));
  return (
    <Card className="mb-4">
      <h2 className="mb-3 text-lg font-semibold">Add person</h2>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Search by name or full email">{(i) => <Input id={i} role="combobox" aria-expanded={list.length > 0} aria-controls="user-results" aria-autocomplete="list" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <Field label="Role for new person">{(i) => <Select id={i} value={role} onChange={(e) => setRole(e.target.value as MemberRole)}><option value="viewer">Viewer</option><option value="editor">Editor</option></Select>}</Field>
      </div>
      {debounced.length >= 2 && (
        <ul id="user-results" role="listbox" aria-label="Matching people" className="mt-2 divide-y rounded-lg border border-neutral-200">
          {list.length === 0 && <li className="p-2 text-sm text-neutral-500">{results.isFetching ? "Searching…" : "No matches"}</li>}
          {list.map((u) => (
            <li key={u.id} role="option" aria-selected="false" className="flex items-center justify-between p-2 text-sm">
              <span className="flex min-w-0 items-center gap-2"><Avatar userId={u.id} name={u.displayName} version={u.avatarVersion} size={24} /><span className="truncate">{u.displayName} {u.email && <span className="text-neutral-500">{u.email}</span>}</span>
                {!u.emailVerified && <span className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600" title="Anyone can sign up with any email. This person hasn't proven theirs by signing in with Google, so check who they are before sharing.">Unverified email</span>}</span>
              <Button disabled={setMember.isPending} aria-label={`Add ${u.displayName}`} onClick={() => setMember.mutate({ userId: u.id, role }, { onSuccess: () => { setText(""); setDebounced(""); } })}>Add</Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function SharingPage() {
  const id = useParams().id!;
  const ds = useDesignSystem(id);
  const members = useMembers(id);
  const setVis = useSetVisibility(id);
  const setMember = useSetMember(id);
  const remove = useRemoveMember(id);
  const transfer = useTransferOwnership(id);
  const [newOwner, setNewOwner] = useState<MemberDto | null>(null);
  if (ds.isLoading || members.isLoading) return <Loading />;
  if (ds.error || members.error || !ds.data) return <ErrorBox error={ds.error ?? members.error} />;
  if (ds.data.myRole !== "owner") return <div><PageTitle>Sharing</PageTitle><p className="text-neutral-600">Only the owner ({ds.data.ownerName}) can change who has access.</p></div>;
  const vis = ds.data.visibility;
  return (
    <div className="max-w-3xl">
      <PageTitle>Sharing</PageTitle>
      <HowTo>
        <dl>
          <dt>Visibility</dt><dd><strong>Private</strong>: only the people listed under Members can open it. <strong>All signed-in users</strong>: everyone with an account can see the published releases in their public feed. The draft stays private either way.</dd>
          <dt>Viewer</dt><dd>Can see published releases.</dd>
          <dt>Editor</dt><dd>Can also change the draft and publish releases.</dd>
          <dt>Owner</dt><dd>You. Only the owner changes sharing; you can hand ownership to a member.</dd>
        </dl>
      </HowTo>
      <Card className="mb-4">
        <fieldset disabled={setVis.isPending}>
          <legend className="mb-3 text-lg font-semibold">Visibility</legend>
          {([["private", "Private — only people you add"], ["allUsers", "All signed-in users can view published versions"]] as const).map(([v, label]) => (
            <label key={v} className="mb-1 flex items-center gap-2 text-sm">
              <input type="radio" name="visibility" checked={vis === v} onChange={() => setVis.mutate(v)} />{label}
            </label>
          ))}
        </fieldset>
      </Card>
      <AddPerson id={id} existing={new Set(members.data!.map((m) => m.userId))} />
      <Card>
        <h2 className="mb-3 text-lg font-semibold">Members</h2>
        <table className="rtable w-full text-sm">
          <thead><tr className="text-left text-xs text-neutral-500"><th className="py-1">Person</th><th>Role</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {members.data!.map((m) => (
              <tr key={m.userId} className="border-t border-neutral-200">
                <td className="py-2" data-label="Person"><span className="flex min-w-0 items-center gap-2"><Avatar userId={m.userId} name={m.displayName} version={m.avatarVersion} size={28} /><span className="min-w-0 break-words">{m.displayName} <span className="text-neutral-500">{m.email}</span></span></span></td>
                <td className="py-2" data-label="Role"><Select aria-label={`Role of ${m.displayName}`} className="w-32" value={m.role} onChange={(e) => setMember.mutate({ userId: m.userId, role: e.target.value as MemberRole })}><option value="viewer">Viewer</option><option value="editor">Editor</option></Select></td>
                <td className="whitespace-nowrap py-2 text-right" data-label="Actions">
                  <Button variant="ghost" aria-label={`Make ${m.displayName} the owner`} title="Make owner" onClick={() => setNewOwner(m)}><Crown size={14} /></Button>
                  <Button variant="ghost" aria-label={`Remove ${m.displayName}`} title="Remove" onClick={() => remove.mutate(m.userId)}><Trash2 size={14} /></Button>
                </td>
              </tr>
            ))}
            {members.data!.length === 0 && <tr><td colSpan={3} className="py-3 text-neutral-500">No members yet.</td></tr>}
          </tbody>
        </table>
      </Card>
      <ConfirmDialog open={newOwner != null} onOpenChange={(o) => !o && setNewOwner(null)} title={`Make ${newOwner?.displayName} the owner?`} confirmLabel="Transfer ownership" busy={transfer.isPending} danger
        description={`${newOwner?.displayName} (${newOwner?.email}) will own this design system and decide who has access. You stay on as an editor; only the new owner can give ownership back.`}
        onConfirm={() => transfer.mutate(newOwner!.userId, { onSuccess: () => { toast(`${newOwner!.displayName} now owns this design system`); setNewOwner(null); } })} />
    </div>
  );
}
