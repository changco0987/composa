import { ApiError, type MeDto } from "@composa/api-client";
import { ImagePlus, KeyRound, LogOut, Trash2 } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useMe } from "../../../shared/api/hooks.ts";
import { Avatar } from "../../../shared/Avatar.tsx";
import { setReduceMotion, useReduceMotion } from "../../../shared/motion.ts";
import { setThemePref, useTheme, type ThemePref } from "../../../shared/theme.ts";
import { toast } from "../../../shared/toast.tsx";
import { Button, Card, ConfirmDialog, ErrorBox, Field, Input, Loading, PageTitle, PasswordInput } from "../../../shared/ui.tsx";
import { Security } from "../components/Security.tsx";
import { useChangeEmail, useChangePassword, useDeleteAccount, useDeleteAvatar, useSignOutOthers, useUpdateProfile, useUploadAvatar } from "../api/queries.ts";

const AVATAR_PX = 256;
const errorText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : null);
const Err = ({ error }: { error: unknown }) => { const t = errorText(error); return t ? <p role="alert" className="animate-fade text-sm text-red-600">{t}</p> : null; };

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card className="mb-4">
      <section aria-label={title}>
        <h2 className="text-lg font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-neutral-600">{description}</p>}
        <div className="mt-4">{children}</div>
      </section>
    </Card>
  );
}

/** Centre-crops to a square and scales to 256 px, so uploads are small and carry no camera metadata (EXIF, GPS). */
async function toAvatar(file: File): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => { throw new Error("That file isn't an image this browser can read."); });
  const side = Math.min(img.width, img.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: AVATAR_PX, height: AVATAR_PX });
  canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
  img.close();
  // WebP where the browser can encode it; otherwise toBlob falls back to PNG. Both are accepted by the API.
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("Could not process the picture."))), "image/webp", 0.85));
}

function Profile({ me }: { me: MeDto }) {
  const update = useUpdateProfile(), toggle = useUpdateProfile(), upload = useUploadAvatar(), remove = useDeleteAvatar();
  const [name, setName] = useState(me.displayName);
  const [shown, setShown] = useState(me.showPresence); // flips at once; rolled back if the save fails
  const [pickError, setPickError] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    setPickError(null);
    if (!file) return;
    try { upload.mutate(await toAvatar(file), { onSuccess: () => toast("Profile picture updated") }); }
    catch (e) { setPickError(errorText(e)); }
  };
  const save = (e: FormEvent) => { e.preventDefault(); update.mutate({ displayName: name }, { onSuccess: () => toast("Name saved") }); };
  return (
    <Section title="Profile" description="Your name and picture are shown to people you work with.">
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <Avatar userId={me.id} name={me.displayName} version={me.avatarVersion} size={72} />
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-neutral-300 bg-surface px-4 text-sm font-medium transition-colors hover:border-neutral-400 hover:bg-neutral-50 focus-within:outline-2 focus-within:outline-brand">
            <ImagePlus size={14} />{me.avatarVersion ? "Change picture" : "Upload picture"}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={upload.isPending}
              onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {me.avatarVersion && <Button variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(undefined)}><Trash2 size={14} />Remove</Button>}
        </div>
      </div>
      {(pickError || upload.error) && <div className="-mt-3 mb-4">{pickError ? <p role="alert" className="text-sm text-red-600">{pickError}</p> : <Err error={upload.error} />}</div>}
      <form onSubmit={save} className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1"><Field label="Display name">{(i) => <Input id={i} value={name} maxLength={100} autoComplete="name" onChange={(e) => setName(e.target.value)} />}</Field></div>
        <Button type="submit" variant="primary" disabled={update.isPending || name.trim() === me.displayName || !name.trim()}>Save name</Button>
      </form>
      <Err error={update.error} />
      <label className="mt-5 flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={shown}
          onChange={(e) => { const v = e.target.checked; setShown(v); toggle.mutate({ showPresence: v }, { onError: () => setShown(!v) }); }} />
        <span><span className="font-medium">Show me to others</span><br /><span className="text-neutral-600">When on, people with the same design system open see that you're there and which section you're in.</span></span>
      </label>
      <Err error={toggle.error} />
    </Section>
  );
}

function Email({ me }: { me: MeDto }) {
  const change = useChangeEmail();
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    change.mutate({ email, currentPassword: password }, { onSuccess: (u) => { toast(`Email changed to ${u.email}`); setEmail(""); setPassword(""); } });
  };
  return (
    <Section title="Email" description={`You sign in with ${me.email}.`}>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="New email">{(i) => <Input id={i} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Current password">{(i) => <PasswordInput id={i} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <div className="sm:col-span-2"><Err error={change.error} /></div>
        <div><Button type="submit" variant="primary" disabled={change.isPending || !email || !password}>Change email</Button></div>
      </form>
    </Section>
  );
}

function Password() {
  const change = useChangePassword();
  const [current, setCurrent] = useState(""), [next, setNext] = useState(""), [confirm, setConfirm] = useState("");
  const mismatch = confirm.length > 0 && next !== confirm;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    change.mutate({ currentPassword: current, newPassword: next }, { onSuccess: () => { toast("Password changed. Other browsers were signed out."); setCurrent(""); setNext(""); setConfirm(""); } });
  };
  return (
    <Section title="Password" description="Changing it signs you out everywhere else. API keys keep working, so revoke any you don't recognise on the API keys page.">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
        <Field label="Current password">{(i) => <PasswordInput id={i} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
        <Field label="New password">{(i) => <PasswordInput id={i} autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} />}</Field>
        <Field label="Confirm new password" error={mismatch ? "Passwords don't match" : undefined}>{(i) => <PasswordInput id={i} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
        <div className="sm:col-span-3"><Err error={change.error} /></div>
        <div><Button type="submit" variant="primary" disabled={change.isPending || !current || next.length < 8 || next !== confirm}>Change password</Button></div>
      </form>
    </Section>
  );
}

function Sessions() {
  const signOut = useSignOutOthers();
  const [confirming, setConfirming] = useState(false);
  return (
    <Section title="Sessions" description="Signed in on a computer you no longer use? End every session except this one. API keys keep working; revoke them on the API keys page.">
      <Button onClick={() => setConfirming(true)}><LogOut size={14} />Sign out everywhere else</Button>
      <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="Sign out everywhere else?" confirmLabel="Sign out others" busy={signOut.isPending}
        description="Every other browser and device signed in to your account will have to sign in again. This one stays signed in."
        onConfirm={() => signOut.mutate(undefined, { onSuccess: () => { toast("Signed out everywhere else"); setConfirming(false); } })} />
    </Section>
  );
}

function Appearance() {
  const { pref } = useTheme();
  const reduce = useReduceMotion();
  const options: [ThemePref, string][] = [["system", "Match my device"], ["light", "Light"], ["dark", "Dark"]];
  return (
    <Section title="Appearance" description="Saved in this browser.">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Theme</legend>
        <div className="flex flex-wrap gap-2">
          {options.map(([v, label]) => (
            <label key={v} className={`flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm transition-colors ${pref === v ? "border-neutral-900 bg-neutral-50" : "border-neutral-300 hover:border-neutral-400"}`}>
              <input type="radio" name="theme" className="accent-[var(--color-accent)]" checked={pref === v} onChange={() => setThemePref(v)} />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="mt-5 flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={reduce} onChange={(e) => setReduceMotion(e.target.checked)} />
        <span><span className="font-medium">Reduce motion</span><br /><span className="text-neutral-600">Turn off page and card animations. Your device's own setting is always respected.</span></span>
      </label>
    </Section>
  );
}

function DeleteAccount() {
  const del = useDeleteAccount();
  const nav = useNavigate();
  const [password, setPassword] = useState("");
  const [confirming, setConfirming] = useState(false);
  return (
    <Card className="mb-4 border-red-200">
      <section aria-label="Delete account">
        <h2 className="text-lg font-semibold text-red-800">Delete account</h2>
        <p className="mt-1 text-sm text-neutral-600">Removes your account, your API keys and your access to shared design systems. Design systems you own must be transferred or deleted first. This can't be undone.</p>
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setConfirming(true); }}>
          <div className="min-w-56 flex-1"><Field label="Current password">{(i) => <PasswordInput id={i} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field></div>
          <Button type="submit" variant="danger" disabled={!password || del.isPending}><Trash2 size={14} />Delete my account</Button>
        </form>
        <div className="mt-2"><Err error={del.error} /></div>
        <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="Delete your account?" confirmLabel="Delete account" danger busy={del.isPending}
          description="Your account is deleted immediately and you are signed out."
          onConfirm={() => del.mutate(password, { onSuccess: () => nav("/login", { replace: true }), onSettled: () => setConfirming(false) })} />
      </section>
    </Card>
  );
}

export function AccountSettingsPage() {
  const me = useMe();
  if (me.isLoading) return <Loading />;
  if (me.error || !me.data) return <ErrorBox error={me.error} />;
  return (
    <div className="max-w-3xl lg:max-w-6xl">
      <PageTitle back={{ to: "/", label: "Design systems" }}>Account settings</PageTitle>
      {/* Two columns on wide screens: who you are on the left, how you sign in and use the app on the right. */}
      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6">
        <div>
          <Profile me={me.data} />
          <Email me={me.data} />
          <Password />
        </div>
        <div>
          <Security me={me.data} />
          <Sessions />
          <Appearance />
          <Section title="API keys" description="Personal keys for AI assistants and scripts (MCP).">
            <Link to="/account/api-keys"><Button><KeyRound size={14} />Manage API keys</Button></Link>
          </Section>
        </div>
      </div>
      <DeleteAccount />
    </div>
  );
}
