import type { ApiKeyDto, ApiKeyScope, ApiKeySecret } from "@composa/api-client";
import { Copy, KeyRound, RefreshCw, Trash2 } from "lucide-react";
import { api } from "@composa/api-client";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useMe } from "../../../shared/api/hooks.ts";
import { GoogleIcon } from "../../../shared/GoogleIcon.tsx";
import { toast } from "../../../shared/toast.tsx";
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Field, Input, Loading, Modal, PageTitle, PasswordInput, Select } from "../../../shared/ui.tsx";
import { useApiKeys, useCreateApiKey, useRevokeApiKey, useRotateApiKey } from "../api/queries.ts";

const EXPIRY_DAYS = [7, 30, 90, 180, 365];
const GRACE = [[0, "Immediately"], [1, "After 1 hour"], [24, "After 24 hours"], [168, "After 7 days"]] as const;
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

export const mcpUrl = () => `${location.origin}/mcp`;

/** Copy-ready setup for the common MCP clients. */
export function connectSnippets(token: string, url = mcpUrl()) {
  return {
    claudeCode: `claude mcp add --transport http composa ${url} --header "Authorization: Bearer ${token}"`,
    json: JSON.stringify({ mcpServers: { composa: { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
  };
}

async function copy(text: string, what: string) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast("Copy failed. Select the text and copy it yourself."); }
}

function CopyBlock({ label, text, multiline }: { label: string; text: string; multiline?: boolean }) {
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center justify-between text-sm font-medium">{label}
        <Button variant="ghost" aria-label={`Copy ${label}`} onClick={() => copy(text, label)}><Copy size={14} />Copy</Button>
      </div>
      {multiline
        ? <pre className="overflow-x-auto rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs">{text}</pre>
        : <Input readOnly aria-label={label} value={text} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />}
    </div>
  );
}

function NewSecret({ secret, onDone }: { secret: ApiKeySecret; onDone: () => void }) {
  const s = connectSnippets(secret.token);
  return (
    <Card className="mb-4 animate-in border-brand">
      <h2 className="mb-1 text-lg font-semibold">Copy your key now</h2>
      <p className="mb-3 text-sm text-neutral-600">This is the only time Composa shows “{secret.key.name}”. It is stored as a hash, so it can't be shown again. Treat it like a password.</p>
      <CopyBlock label="API key" text={secret.token} />
      <CopyBlock label="Claude Code command" text={s.claudeCode} />
      <CopyBlock label="MCP client config (Cursor, VS Code and other clients)" text={s.json} multiline />
      <div className="flex justify-end"><Button variant="primary" onClick={onDone}>I've saved it</Button></div>
    </Card>
  );
}

/** A new key outlives this session, so it takes the password, or for a Google-only account a fresh Google confirmation. */
function OwnerCheck({ password, setPassword, confirmed }: { password: string; setPassword: (p: string) => void; confirmed: boolean }) {
  const me = useMe();
  if (!me.data) return null;
  if (me.data.hasPassword)
    return <Field label="Your password">{(i) => <PasswordInput id={i} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>;
  return confirmed
    ? <p className="text-sm text-neutral-600">Confirmed with Google. Continue within 5 minutes.</p>
    : <Button type="button" onClick={() => location.assign(api.auth.googleUrl("reauth", "/account/api-keys"))}><GoogleIcon />Confirm with Google</Button>;
}

const canProve = (hasPassword: boolean | undefined, password: string, confirmed: boolean) => (hasPassword ? password.length > 0 : confirmed);

function CreateKey({ onCreated, confirmed, onUsed }: { onCreated: (s: ApiKeySecret) => void; confirmed: boolean; onUsed: () => void }) {
  const create = useCreateApiKey();
  const me = useMe();
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [scope, setScope] = useState<ApiKeyScope>("full");
  const [days, setDays] = useState(90);
  return (
    <Card className="mb-4">
      <h2 className="mb-3 text-lg font-semibold">New key</h2>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => {
        e.preventDefault();
        create.mutate({ name: name.trim(), scope, expiresInDays: days, currentPassword: password || undefined },
          { onSuccess: (s) => { setName(""); setPassword(""); onUsed(); onCreated(s); }, onError: () => setPassword("") });
      }}>
        <div className="min-w-48 flex-1"><Field label="Key name">{(i) => <Input id={i} required maxLength={100} placeholder="e.g. Claude Code on my laptop" value={name} onChange={(e) => setName(e.target.value)} />}</Field></div>
        <Field label="Access">{(i) => <Select id={i} className="w-40" value={scope} onChange={(e) => setScope(e.target.value as ApiKeyScope)}><option value="full">Full access</option><option value="read">Read-only</option></Select>}</Field>
        <Field label="Expires after">{(i) => <Select id={i} className="w-32" value={days} onChange={(e) => setDays(Number(e.target.value))}>{EXPIRY_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</Select>}</Field>
        <OwnerCheck password={password} setPassword={setPassword} confirmed={confirmed} />
        <Button type="submit" variant="primary" disabled={!name.trim() || !canProve(me.data?.hasPassword, password, confirmed) || create.isPending}><KeyRound size={14} />Create key</Button>
      </form>
    </Card>
  );
}

function RotateDialog({ apiKey, onClose, onRotated, confirmed, onUsed }: { apiKey: ApiKeyDto; onClose: () => void; onRotated: (s: ApiKeySecret) => void; confirmed: boolean; onUsed: () => void }) {
  const rotate = useRotateApiKey();
  const me = useMe();
  const [password, setPassword] = useState("");
  const [grace, setGrace] = useState(24);
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`Rotate “${apiKey.name}”`} description="You get a new key with the same name, access and lifetime. Update your AI clients, then let the old key expire.">
      <div className="space-y-3">
        <Field label="Old key stops working">{(i) => <Select id={i} value={grace} onChange={(e) => setGrace(Number(e.target.value))}>{GRACE.map(([h, l]) => <option key={h} value={h}>{l}</option>)}</Select>}</Field>
        <OwnerCheck password={password} setPassword={setPassword} confirmed={confirmed} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!canProve(me.data?.hasPassword, password, confirmed) || rotate.isPending}
            onClick={() => rotate.mutate({ id: apiKey.id, graceHours: grace, currentPassword: password || undefined },
              { onSuccess: (s) => { onUsed(); onClose(); onRotated(s); }, onError: () => setPassword("") })}><RefreshCw size={14} />Rotate key</Button>
        </div>
      </div>
    </Modal>
  );
}

export function ApiKeysPage() {
  const keys = useApiKeys();
  const revoke = useRevokeApiKey();
  const [secret, setSecret] = useState<ApiKeySecret | null>(null);
  const [rotating, setRotating] = useState<ApiKeyDto | null>(null);
  const [revoking, setRevoking] = useState<ApiKeyDto | null>(null);
  // Back from "Confirm with Google" (?google=confirmed): good for one key, within 5 minutes.
  const [params, setParams] = useSearchParams();
  const [confirmed, setConfirmed] = useState(false);
  const seen = useRef(false);
  useEffect(() => {
    if (params.get("google") !== "confirmed" || seen.current) return;
    seen.current = true; // effects run twice in development
    setConfirmed(true);
    toast("Confirmed with Google. Create or rotate your key now.");
    setParams((p) => { p.delete("google"); return p; }, { replace: true });
  }, [params, setParams]);
  const used = () => setConfirmed(false);
  if (keys.isLoading) return <Loading />;
  if (keys.error) return <ErrorBox error={keys.error} />;
  const now = Date.now();
  return (
    <div className="max-w-4xl">
      <PageTitle back={{ to: "/account/settings", label: "Account settings" }}>API keys</PageTitle>
      <p className="mb-4 text-sm text-neutral-600">
        Connect AI assistants (Claude Code, Claude Desktop, Cursor, VS Code) to Composa through its MCP server at <code className="rounded bg-neutral-100 px-1">{mcpUrl()}</code>.
        A key acts as you, with your access to each design system. Read-only keys can't change anything.
      </p>
      {secret && <NewSecret secret={secret} onDone={() => setSecret(null)} />}
      <CreateKey onCreated={setSecret} confirmed={confirmed} onUsed={used} />
      <Card>
        <h2 className="mb-3 text-lg font-semibold">Your keys</h2>
        <div className="overflow-x-auto">
          <table className="rtable w-full text-sm">
            <thead><tr className="text-left text-xs text-neutral-500"><th className="py-1">Name</th><th>Key</th><th>Access</th><th>Expires</th><th>Last used</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {keys.data!.map((k) => {
                const expired = new Date(k.expiresAt).getTime() <= now;
                return (
                  <tr key={k.id} className="border-t border-neutral-200">
                    <td className="py-2 font-medium" data-label="Name">{k.name}{k.rotatedAt && !expired && <> <Badge tone="amber">Replaced</Badge></>}</td>
                    <td className="py-2 font-mono text-xs" data-label="Key">cmp_…{k.last4}</td>
                    <td className="py-2" data-label="Access"><Badge tone={k.scope === "read" ? "blue" : "neutral"}>{k.scope === "read" ? "Read-only" : "Full"}</Badge></td>
                    <td className="py-2" data-label="Expires">{expired ? <Badge tone="red">Expired</Badge> : date(k.expiresAt)}</td>
                    <td className="py-2" data-label="Last used">{k.lastUsedAt ? date(k.lastUsedAt) : "Never"}</td>
                    <td className="whitespace-nowrap py-2 text-right">
                      {!expired && !k.rotatedAt && <Button variant="ghost" aria-label={`Rotate ${k.name}`} onClick={() => setRotating(k)}><RefreshCw size={14} /></Button>}
                      <Button variant="ghost" aria-label={`Revoke ${k.name}`} onClick={() => setRevoking(k)}><Trash2 size={14} /></Button>
                    </td>
                  </tr>
                );
              })}
              {keys.data!.length === 0 && <tr><td colSpan={6} className="py-3 text-neutral-500">No keys yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      {rotating && <RotateDialog apiKey={rotating} onClose={() => setRotating(null)} onRotated={setSecret} confirmed={confirmed} onUsed={used} />}
      <ConfirmDialog open={!!revoking} onOpenChange={(o) => !o && setRevoking(null)} danger busy={revoke.isPending}
        title={`Revoke “${revoking?.name}”?`} description="Anything using this key stops working immediately. This can't be undone." confirmLabel="Revoke key"
        onConfirm={() => revoking && revoke.mutate(revoking.id, { onSuccess: () => setRevoking(null) })} />
    </div>
  );
}
