import { api, ApiError, type AdminActivity, type AdminUserRow } from "@composa/api-client";
import { Ban, KeyRound, LogOut, RotateCcw, ShieldCheck, ShieldOff, Trash2, UserCheck } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router";
import { useMe } from "../../../shared/api/hooks.ts";
import { Avatar } from "../../../shared/Avatar.tsx";
import { toast } from "../../../shared/toast.tsx";
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, PageTitle, Select, Textarea } from "../../../shared/ui.tsx";
import { useAdminAction, useAdminActivity, useAdminLog, useAdminUser, useAdminUsers } from "../api/queries.ts";
import { Pager } from "../components/Pager.tsx";

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");

/** What account events mean, in words. Unknown types show as they are. */
const EVENTS: Record<string, string> = {
  "sign-in": "Signed in", "sign-in.failed": "Sign-in failed", "sign-out": "Signed out", "sessions.end": "Signed out everywhere else",
  "password.change": "Changed password", "password.set": "Set a password", "email.change": "Changed email",
  "two-factor.on": "Turned on two-factor", "two-factor.off": "Turned off two-factor", "passkey.add": "Added a passkey", "passkey.remove": "Removed a passkey",
  "api-key.create": "Created an API key", "api-key.rotate": "Rotated an API key", "api-key.revoke": "Revoked an API key",
  "google.connect": "Connected Google", "google.disconnect": "Disconnected Google",
  "admin.suspend": "Suspended", "admin.reactivate": "Reactivated", "admin.sign-out": "Signed out everywhere", "admin.revoke-keys": "API keys revoked",
  "admin.reset-security": "Sign-in security reset", "admin.delete": "Account deleted", "admin.grant": "Made admin", "admin.revoke": "Admin removed",
  "admin.hand-over": "Design system handed over",
};
const eventLabel = (type: string) => EVENTS[type] ?? type;

/** Admin pages need an admin with two-factor or a passkey; the API says which is missing. */
function Gate({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.isLoading) return <Loading />;
  if (!me.data?.isAdmin) return <div><PageTitle>Backoffice</PageTitle><p className="text-neutral-600">The backoffice is for admins only.</p></div>;
  return <>{children}</>;
}

function Tabs() {
  const tab = ({ isActive }: { isActive: boolean }) => `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-neutral-100" : "hover:bg-neutral-100"}`;
  return (
    <nav aria-label="Backoffice" className="mb-4 flex gap-1">
      <NavLink end to="/admin" className={tab}>Users</NavLink>
      <NavLink to="/admin/log" className={tab}>Admin log</NavLink>
    </nav>
  );
}

function StatusBadges({ u }: { u: AdminUserRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      {u.suspendedAt && <Badge tone="red">Suspended</Badge>}
      {u.isAdmin && <Badge tone="blue">{u.serverAdmin ? "Server admin" : "Admin"}</Badge>}
      {!u.emailVerified && <Badge>Unverified email</Badge>}
    </span>
  );
}

const signIn = (u: AdminUserRow) => [u.hasPassword && "Password", u.googleConnected && "Google", u.twoFactorEnabled && "2FA"].filter(Boolean).join(" · ") || "—";

export function AdminUsersPage() {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "suspended" | "admins">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  useEffect(() => { const t = setTimeout(() => { setQuery(text.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [text]);
  const users = useAdminUsers({ query, status, page, pageSize });
  return (
    <Gate>
      <PageTitle>Backoffice</PageTitle>
      <Tabs />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1"><Field label="Search name or email">{(i) => <Input id={i} type="search" value={text} onChange={(e) => setText(e.target.value)} />}</Field></div>
        <Field label="Show">{(i) => (
          <Select id={i} className="w-40" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1); }}>
            <option value="all">Everyone</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="admins">Admins</option>
          </Select>
        )}</Field>
      </div>
      {users.error ? <ErrorBox error={users.error} /> : !users.data ? <Loading /> : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Users</caption>
            <thead className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-500">
              <tr><th className="p-3">Person</th><th className="p-3">Status</th><th className="p-3">Signs in with</th><th className="p-3">Owns</th><th className="p-3">Last seen</th><th className="p-3">Joined</th></tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {users.data.items.length === 0 && <tr><td colSpan={6} className="p-3 text-neutral-500">No matches</td></tr>}
              {users.data.items.map((u) => (
                <tr key={u.id}>
                  <td className="p-3">
                    <Link to={`/admin/users/${u.id}`} className="flex min-w-0 items-center gap-2 hover:underline">
                      <Avatar userId={u.id} name={u.displayName} version={u.avatarVersion} size={28} />
                      <span className="min-w-0"><span className="block truncate font-medium">{u.displayName}</span><span className="block truncate text-neutral-500">{u.email}</span></span>
                    </Link>
                  </td>
                  <td className="p-3"><StatusBadges u={u} /></td>
                  <td className="p-3">{signIn(u)}</td>
                  <td className="p-3">{u.ownedDesignSystems}</td>
                  <td className="p-3 whitespace-nowrap">{when(u.lastSeenAt)}</td>
                  <td className="p-3 whitespace-nowrap">{when(u.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {users.data && <Pager label="Users" page={page} pageSize={pageSize} shown={users.data} onPage={setPage} onPageSize={setPageSize} />}
    </Gate>
  );
}

type Action = "suspend" | "reactivate" | "sign-out" | "revoke-keys" | "reset-security" | "delete" | "grant" | "revoke";
const ACTIONS: Record<Action, { title: string; what: string; label: string; danger?: boolean }> = {
  suspend: { title: "Suspend this account?", what: "Every way in stops working (password, Google, passkeys, API keys) and all sessions end. Their data stays. You can reactivate later.", label: "Suspend", danger: true },
  reactivate: { title: "Reactivate this account?", what: "They can sign in again. Sessions that ended stay ended.", label: "Reactivate" },
  "sign-out": { title: "Sign them out everywhere?", what: "Every browser session ends. Their password, API keys and data are unchanged.", label: "Sign out everywhere" },
  "revoke-keys": { title: "Revoke all their API keys?", what: "AI clients and scripts using their keys stop working. They can make new keys.", label: "Revoke keys", danger: true },
  "reset-security": { title: "Reset sign-in security?", what: "Turns off two-factor, removes their passkeys and clears password lockouts, so they can sign in with just their password. Use this only once you're sure who you're helping.", label: "Reset", danger: true },
  delete: { title: "Delete this account?", what: "Permanent. Their account, sessions, keys and history go; design systems they own must be handed over first. Their past edits stay in each design system's activity.", label: "Delete account", danger: true },
  grant: { title: "Make them an admin?", what: "They can see every account and do everything you can here (once they turn on two-factor or add a passkey).", label: "Make admin" },
  revoke: { title: "Remove their admin role?", what: "They lose access to the backoffice.", label: "Remove admin", danger: true },
};

/** Asks for the reason every action needs, then runs it. */
function ActionDialog({ userId, action, onClose }: { userId: string; action: Action; onClose: () => void }) {
  const a = ACTIONS[action];
  const [reason, setReason] = useState("");
  const navigate = useNavigate();
  const run = useAdminAction((r: string) => action === "grant" || action === "revoke" ? api.admin.setAdmin(userId, action === "grant", r) : api.admin.act(userId, action, r));
  return (
    <Modal open onOpenChange={(o) => !o && !run.isPending && onClose()} title={a.title} description={a.what}>
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        run.mutateAsync(reason.trim()).then(() => { toast(`Done: ${a.label.toLowerCase()}`); onClose(); if (action === "delete") navigate("/admin"); }, () => {});
      }}>
        <Field label="Reason (kept in the admin log)">{(i) => <Textarea id={i} rows={2} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2">
          <Button type="button" disabled={run.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={a.danger ? "danger" : "primary"} disabled={reason.trim().length < 3 || run.isPending}>{a.label}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Picks a new owner (search by name or email) and moves the design system to them. */
function HandOverDialog({ ds, fromUserId, onClose }: { ds: { id: string; name: string }; fromUserId: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [to, setTo] = useState<AdminUserRow | null>(null);
  const [reason, setReason] = useState("");
  useEffect(() => { const t = setTimeout(() => setQuery(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const found = useAdminUsers({ query, status: "active", page: 1, pageSize: 20 }, query.length >= 2);
  const run = useAdminAction((r: string) => api.admin.handOver(ds.id, { fromUserId, toUserId: to!.id, reason: r }));
  const options = query.length >= 2 ? (found.data?.items ?? []).filter((u) => u.id !== fromUserId).slice(0, 8) : [];
  return (
    <Modal open onOpenChange={(o) => !o && !run.isPending && onClose()} title={`Hand over “${ds.name}”`} description="The new owner decides who has access. The current owner stays on as an editor.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run.mutateAsync(reason.trim()).then(() => { toast(`${ds.name} now belongs to ${to!.displayName}`); onClose(); }, () => {}); }}>
        <Field label="New owner (name or email)">{(i) => <Input id={i} type="search" value={text} onChange={(e) => { setText(e.target.value); setTo(null); }} />}</Field>
        {!to && options.length > 0 && (
          <ul aria-label="Matching people" className="divide-y rounded-lg border border-neutral-200 text-sm">
            {options.map((u) => <li key={u.id}><button type="button" className="w-full p-2 text-left hover:bg-neutral-100" onClick={() => setTo(u)}>{u.displayName} <span className="text-neutral-500">{u.email}</span></button></li>)}
          </ul>
        )}
        {to && <p className="text-sm">New owner: <strong>{to.displayName}</strong> ({to.email})</p>}
        <Field label="Reason (kept in the admin log)">{(i) => <Textarea id={i} rows={2} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2">
          <Button type="button" disabled={run.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!to || reason.trim().length < 3 || run.isPending}>Hand over</Button>
        </div>
      </form>
    </Modal>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs uppercase tracking-wide text-neutral-500">{label}</dt><dd className="mt-0.5">{children}</dd></div>;
}

function ActivityList({ items }: { items: AdminActivity[] }) {
  if (items.length === 0) return <p className="text-sm text-neutral-500">Nothing yet.</p>;
  return (
    <ol className="divide-y divide-neutral-100 text-sm">
      {items.map((a, i) => (
        <li key={`${a.at}-${i}`} className="flex flex-wrap gap-x-3 gap-y-0.5 py-2">
          <time className="w-40 shrink-0 text-neutral-500" dateTime={a.at}>{when(a.at)}</time>
          <span className="min-w-0 flex-1">
            {a.kind === "design-system"
              ? <><Link className="font-medium hover:underline" to={`/ds/${a.designSystemId}`}>{a.designSystemName}</Link>: {a.detail}</>
              : <><span className="font-medium">{eventLabel(a.type)}</span>{a.detail && <span className="text-neutral-600"> · {a.detail}</span>}</>}
            {a.actorName && <span className="text-neutral-500"> · by {a.actorName}</span>}
            {a.network && <span className="text-neutral-400"> · {a.network}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function AdminUserPage() {
  const id = useParams().userId!;
  const me = useMe();
  const user = useAdminUser(id);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const activity = useAdminActivity(id, { page, pageSize });
  const [action, setAction] = useState<Action | null>(null);
  const [handOver, setHandOver] = useState<{ id: string; name: string } | null>(null);
  if (user.error) return <Gate><PageTitle back={{ to: "/admin", label: "Users" }}>User</PageTitle><ErrorBox error={user.error instanceof ApiError && user.error.status === 404 ? new Error("This account doesn't exist (any more).") : user.error} /></Gate>;
  if (!user.data) return <Gate><Loading /></Gate>;
  const { user: u, designSystems, sessions, apiKeys } = user.data;
  const self = u.id === me.data?.id;
  const canAct = !self && !u.isAdmin;
  return (
    <Gate>
      <PageTitle back={{ to: "/admin", label: "Users" }}>{u.displayName}</PageTitle>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Avatar userId={u.id} name={u.displayName} version={u.avatarVersion} size={40} />
        <span className="text-neutral-600">{u.email}</span>
        <StatusBadges u={u} />
      </div>
      {u.suspendedAt && <p role="status" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">Suspended {when(u.suspendedAt)}: {user.data.suspendedReason}</p>}

      <Card className="mb-4">
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <Fact label="Joined">{when(u.createdAt)}</Fact>
          <Fact label="Last seen">{when(u.lastSeenAt)}</Fact>
          <Fact label="Signs in with">{signIn(u)}{user.data.passkeys > 0 && ` · ${user.data.passkeys} passkey${user.data.passkeys === 1 ? "" : "s"}`}</Fact>
          <Fact label="Code lockout">{user.data.lockoutEnd ? `until ${when(user.data.lockoutEnd)}` : "None"}</Fact>
          <Fact label="Sessions">{sessions.length}</Fact>
          <Fact label="Active API keys">{apiKeys.length}</Fact>
        </dl>
      </Card>

      <Card className="mb-4">
        <h2 className="mb-3 text-lg font-semibold">Actions</h2>
        {self ? <p className="text-sm text-neutral-600">This is you. Manage your own account in Account settings.</p> : (
          <div className="flex flex-wrap gap-2">
            {canAct && (u.suspendedAt
              ? <Button onClick={() => setAction("reactivate")}><UserCheck size={14} />Reactivate</Button>
              : <Button variant="danger" onClick={() => setAction("suspend")}><Ban size={14} />Suspend</Button>)}
            {canAct && <Button onClick={() => setAction("sign-out")}><LogOut size={14} />Sign out everywhere</Button>}
            {canAct && <Button onClick={() => setAction("revoke-keys")} disabled={apiKeys.length === 0}><KeyRound size={14} />Revoke API keys</Button>}
            {canAct && <Button onClick={() => setAction("reset-security")}><RotateCcw size={14} />Reset sign-in security</Button>}
            {u.isAdmin
              ? !u.serverAdmin && <Button onClick={() => setAction("revoke")}><ShieldOff size={14} />Remove admin</Button>
              : !u.suspendedAt && <Button onClick={() => setAction("grant")}><ShieldCheck size={14} />Make admin</Button>}
            {canAct && <Button variant="danger" onClick={() => setAction("delete")}><Trash2 size={14} />Delete account</Button>}
          </div>
        )}
        {u.isAdmin && !self && <p className="mt-2 text-sm text-neutral-600">{u.serverAdmin ? "A server admin (set in Admin__Emails): only removable on the server." : "Admins can't act on other admins. Remove the admin role first."}</p>}
      </Card>

      <Card className="mb-4">
        <h2 className="mb-3 text-lg font-semibold">Design systems</h2>
        {designSystems.length === 0 ? <p className="text-sm text-neutral-500">None.</p> : (
          <ul className="divide-y divide-neutral-100 text-sm">
            {designSystems.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2 py-2">
                <Link to={`/ds/${d.id}`} className="font-medium hover:underline">{d.name}</Link>
                <Badge>{d.role}</Badge>{d.archivedAt && <Badge tone="amber">Archived</Badge>}
                {d.role === "owner" && canAct && <Button className="ml-auto" onClick={() => setHandOver({ id: d.id, name: d.name })}>Hand over</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {(sessions.length > 0 || apiKeys.length > 0) && (
        <Card className="mb-4">
          <h2 className="mb-3 text-lg font-semibold">Sessions and API keys</h2>
          <ul className="space-y-1 text-sm">
            {sessions.map((s) => <li key={s.id}>Browser session · started {when(s.createdAt)} · last seen {when(s.lastSeenAt)}</li>)}
            {apiKeys.map((k) => <li key={k.id}>API key “{k.name}” (cmp_…{k.last4}, {k.scope === "read" ? "read-only" : "full access"}) · last used {when(k.lastUsedAt)} · expires {when(k.expiresAt)}</li>)}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="mb-3 text-lg font-semibold">Activity</h2>
        {activity.error ? <ErrorBox error={activity.error} /> : !activity.data ? <Loading /> : (
          <>
            <ActivityList items={activity.data.items} />
            <Pager label="Activity" page={page} pageSize={pageSize} shown={activity.data} onPage={setPage} onPageSize={setPageSize} />
          </>
        )}
      </Card>

      {action && <ActionDialog userId={u.id} action={action} onClose={() => setAction(null)} />}
      {handOver && <HandOverDialog ds={handOver} fromUserId={u.id} onClose={() => setHandOver(null)} />}
    </Gate>
  );
}

export function AdminLogPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const log = useAdminLog({ page, pageSize });
  const items = log.data?.items ?? [];
  return (
    <Gate>
      <PageTitle>Backoffice</PageTitle>
      <Tabs />
      <Card>
        {log.error ? <ErrorBox error={log.error} /> : !log.data ? <Loading /> : items.length === 0 ? <p className="text-sm text-neutral-500">No admin actions yet.</p> : (
          <ol className="divide-y divide-neutral-100 text-sm">
            {items.map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex flex-wrap gap-x-3 py-2">
                <time className="w-40 shrink-0 text-neutral-500" dateTime={e.at}>{when(e.at)}</time>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{e.actorName}</span> · {eventLabel(e.type)} · {e.userName ? <Link className="hover:underline" to={`/admin/users/${e.userId}`}>{e.userName}</Link> : "a deleted account"}
                  <span className="text-neutral-600"> · {e.detail}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
        {log.data && log.data.total > 0 && <Pager label="Admin log" page={page} pageSize={pageSize} shown={log.data} onPage={setPage} onPageSize={setPageSize} />}
      </Card>
    </Gate>
  );
}
