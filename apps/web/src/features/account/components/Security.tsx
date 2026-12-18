import { ApiError, type MeDto } from "@composa/api-client";
import { Copy, Download, Fingerprint, ShieldCheck, Trash2 } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState, type ReactNode } from "react";
import { downloadText } from "../../../shared/download.ts";
import { toast } from "../../../shared/toast.tsx";
import { Badge, Button, Card, ConfirmDialog, Field, Input, Modal, PasswordInput } from "../../../shared/ui.tsx";
import { passkeyCancelled, passkeysSupported } from "../../../shared/webauthn.ts";
import {
  useAddPasskey, useDeletePasskey, useNewRecoveryCodes, usePasskeys, useTwoFactorDisable, useTwoFactorEnable, useTwoFactorSetup,
} from "../api/queries.ts";

const errorText = (e: unknown) => (passkeyCancelled(e) ? null : e instanceof ApiError ? e.message : e instanceof Error ? e.message : null);
const Err = ({ error }: { error: unknown }) => { const t = errorText(error); return t ? <p role="alert" className="animate-fade text-sm text-red-600">{t}</p> : null; };
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** Passkeys and two-factor authentication. */
export function Security({ me }: { me: MeDto }) {
  return (
    <Card className="mb-4">
      <section aria-label="Sign-in security" className="space-y-6">
        <div>
          <h2 className="text-lg font-semibold">Sign-in security</h2>
          <p className="mt-1 text-sm text-neutral-600">Passkeys let you sign in with your fingerprint, face or device PIN. Two-factor authentication asks for a code from your phone after your password.</p>
        </div>
        <Passkeys />
        <TwoFactor enabled={me.twoFactorEnabled} />
      </section>
    </Card>
  );
}

function Sub({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  return <div className="border-t border-neutral-200 pt-4"><h3 className="mb-2 flex items-center gap-2 font-medium">{title}{badge}</h3>{children}</div>;
}

function Passkeys() {
  const list = usePasskeys();
  const del = useDeletePasskey();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  return (
    <Sub title="Passkeys" badge={list.data?.length ? <Badge tone="green">{list.data.length}</Badge> : undefined}>
      {list.data?.length ? (
        <ul className="mb-3 divide-y divide-neutral-200 rounded-lg border border-neutral-200 text-sm" aria-label="Your passkeys">
          {list.data.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0"><span className="block truncate font-medium">{p.name}</span>
                <span className="text-xs text-neutral-500">Added {date(p.createdAt)}{p.lastUsedAt ? ` · last used ${date(p.lastUsedAt)}` : " · not used yet"}</span></span>
              <Button variant="ghost" aria-label={`Remove passkey ${p.name}`} onClick={() => setRemoving(p)}><Trash2 size={14} /></Button>
            </li>
          ))}
        </ul>
      ) : <p className="mb-3 text-sm text-neutral-600">No passkeys yet.</p>}
      {passkeysSupported()
        ? <Button onClick={() => setAdding(true)}><Fingerprint size={14} />Add a passkey</Button>
        : <p className="text-sm text-neutral-500">This browser can't create passkeys.</p>}
      {adding && <AddPasskey onClose={() => setAdding(false)} />}
      <ConfirmDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} danger title="Remove passkey?" confirmLabel="Remove" busy={del.isPending}
        description={`You won't be able to sign in with "${removing?.name}" any more. Also remove it from the device's password manager if you no longer need it.`}
        onConfirm={() => del.mutate(removing!.id, { onSuccess: () => { toast("Passkey removed"); setRemoving(null); } })} />
    </Sub>
  );
}

function guessDeviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "This device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return browser ? `${browser} on ${os}` : os;
}

function AddPasskey({ onClose }: { onClose: () => void }) {
  const add = useAddPasskey();
  const [name, setName] = useState(guessDeviceName);
  const [password, setPassword] = useState("");
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Add a passkey" description="Your browser or device will ask you to confirm with your fingerprint, face, PIN or security key.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate({ name: name.trim(), password }, { onSuccess: () => { toast("Passkey added"); onClose(); } }); }}>
        <Field label="Name">{(id) => <Input id={id} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Current password">{(id) => <PasswordInput id={id} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Err error={add.error} />
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={add.isPending || !name.trim() || !password}>Continue</Button></div>
      </form>
    </Modal>
  );
}

function TwoFactor({ enabled }: { enabled: boolean }) {
  const [dialog, setDialog] = useState<"setup" | "off" | "codes" | null>(null);
  return (
    <Sub title="Two-factor authentication" badge={enabled ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}>
      <p className="mb-3 text-sm text-neutral-600">
        {enabled ? "Signing in with your password also asks for a code from your authenticator app." : "Use an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password."}
      </p>
      {enabled
        ? <div className="flex flex-wrap gap-2"><Button onClick={() => setDialog("codes")}>New recovery codes</Button><Button variant="danger" onClick={() => setDialog("off")}>Turn off</Button></div>
        : <Button onClick={() => setDialog("setup")}><ShieldCheck size={14} />Set up</Button>}
      {dialog === "setup" && <SetupTwoFactor onClose={() => setDialog(null)} />}
      {dialog === "off" && <TurnOff onClose={() => setDialog(null)} />}
      {dialog === "codes" && <RenewCodes onClose={() => setDialog(null)} />}
    </Sub>
  );
}

function SetupTwoFactor({ onClose }: { onClose: () => void }) {
  const setup = useTwoFactorSetup();
  const enable = useTwoFactorEnable();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => { if (setup.data) QRCode.toDataURL(setup.data.otpAuthUri, { margin: 1, width: 200 }).then(setQr, () => setQr(null)); }, [setup.data]);
  if (enable.data) return <CodesDialog codes={enable.data.codes} title="Two-factor authentication is on" onClose={onClose} />;
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Set up two-factor authentication"
      description={setup.data ? "Scan the QR code with your authenticator app, then enter the 6-digit code it shows." : "Confirm your password to start."}>
      {!setup.data ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setup.mutate(password); }}>
          <Field label="Current password">{(id) => <PasswordInput id={id} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          <Err error={setup.error} />
          <div className="flex justify-end"><Button type="submit" variant="primary" disabled={setup.isPending || !password}>Continue</Button></div>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); enable.mutate(code.trim()); }}>
          <div className="flex justify-center rounded-lg bg-white p-2">{qr ? <img src={qr} width={200} height={200} alt="QR code for your authenticator app" /> : <div className="size-[200px]" />}</div>
          <p className="text-xs text-neutral-600">Can't scan? Enter this key in the app:</p>
          <p className="break-all rounded-lg bg-neutral-100 px-3 py-2 font-mono text-sm" aria-label="Setup key">{setup.data.secret.match(/.{1,4}/g)!.join(" ")}</p>
          <Field label="6-digit code">{(id) => <Input id={id} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} />}</Field>
          <Err error={enable.error} />
          <div className="flex justify-end"><Button type="submit" variant="primary" disabled={enable.isPending || code.trim().length !== 6}>Turn on</Button></div>
        </form>
      )}
    </Modal>
  );
}

function CodesDialog({ codes, title, onClose }: { codes: string[]; title: string; onClose: () => void }) {
  const text = codes.join("\n");
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={title}
      description="Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone. They won't be shown again.">
      <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-2 rounded-lg bg-neutral-100 p-3 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button onClick={() => navigator.clipboard.writeText(text).then(() => toast("Recovery codes copied"))}><Copy size={14} />Copy</Button>
        <Button onClick={() => downloadText("composa-recovery-codes.txt", `Composa recovery codes\n\n${text}\n`, "text/plain")}><Download size={14} />Download</Button>
        <Button variant="primary" onClick={onClose}>I've saved them</Button>
      </div>
    </Modal>
  );
}

function TurnOff({ onClose }: { onClose: () => void }) {
  const off = useTwoFactorDisable();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Turn off two-factor authentication" description="Your password alone will sign you in again. Your recovery codes stop working.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); off.mutate({ password, code: code.trim() }, { onSuccess: () => { toast("Two-factor authentication turned off"); onClose(); } }); }}>
        <Field label="Current password">{(id) => <PasswordInput id={id} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Field label="Code from your app, or a recovery code">{(id) => <Input id={id} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />}</Field>
        <Err error={off.error} />
        <div className="flex justify-end"><Button type="submit" variant="danger" disabled={off.isPending || !password || !code.trim()}>Turn off</Button></div>
      </form>
    </Modal>
  );
}

function RenewCodes({ onClose }: { onClose: () => void }) {
  const renew = useNewRecoveryCodes();
  const [code, setCode] = useState("");
  if (renew.data) return <CodesDialog codes={renew.data.codes} title="New recovery codes" onClose={onClose} />;
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="New recovery codes" description="Your old recovery codes stop working.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); renew.mutate(code.trim()); }}>
        <Field label="Code from your app, or a recovery code">{(id) => <Input id={id} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />}</Field>
        <Err error={renew.error} />
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={renew.isPending || !code.trim()}>Get new codes</Button></div>
      </form>
    </Modal>
  );
}
