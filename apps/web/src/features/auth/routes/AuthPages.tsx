import { zodResolver } from "@hookform/resolvers/zod";
import { api, ApiError } from "@composa/api-client";
import { Fingerprint } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { useAuthProviders } from "../../../shared/api/hooks.ts";
import { GoogleIcon } from "../../../shared/GoogleIcon.tsx";
import { ThemeToggle } from "../../../shared/ThemeToggle.tsx";
import { Button, Field, Input, PasswordInput } from "../../../shared/ui.tsx";
import { passkeyCancelled, passkeysSupported } from "../../../shared/webauthn.ts";
import { useAuthMutation, usePasskeySignIn, useTwoFactorLogin } from "../api/queries.ts";

const loginSchema = z.object({ email: z.string().min(1, "Email is required").email("Enter a valid email"), password: z.string().min(1, "Password is required") });
const registerSchema = loginSchema.extend({
  displayName: z.string().trim().min(1, "Display name is required").max(100),
  password: z.string().min(1, "Password is required").min(8, "At least 8 characters").max(128),
});

/** Where Google sends people back with ?error=. */
const GOOGLE_ERRORS: Record<string, string> = {
  "google-cancelled": "Google sign-in was cancelled.",
  suspended: "This account is suspended. Contact the administrator.",
  "google-failed": "Google sign-in didn't work. Please try again.",
  "google-unverified": "That Google account's email isn't verified, so it can't be used to create an account.",
  "google-email-taken": "An account with this email already exists. Sign in with your password, then connect Google in Account settings.",
};

/** A path on this site, or null (never another site). */
// Control characters too: browsers drop tabs, so "/\t/x" would mean "//x".
const localPath = (p: string | null) => (p && p.startsWith("/") && !p.startsWith("//") && !p.startsWith("/\\") && !/[\u0000-\u001f\u007f]/.test(p) ? p : null);

/** Pill buttons, as in the split-hero direction. Scoped to the auth pages. */
const PILL = "h-10 rounded-full justify-center";

function AuthForm({ kind }: { kind: "login" | "register" }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  // After Google with two-factor on, the server sends the browser here with ?step=two-factor&returnTo=…
  const from = (useLocation().state as { from?: string } | null)?.from ?? localPath(params.get("returnTo")) ?? "/";
  const googleErr = GOOGLE_ERRORS[params.get("error") ?? ""];
  const mutation = useAuthMutation(kind);
  const form = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(kind === "login" ? loginSchema : registerSchema) as never,
    defaultValues: { email: "", password: "", displayName: "" },
  });
  const { register, handleSubmit, formState: { errors }, watch } = form;
  const password = watch("password");
  const [needCode, setNeedCode] = useState(kind === "login" && params.get("step") === "two-factor");
  const passkey = usePasskeySignIn();
  const done = () => nav(from, { replace: true });
  const submit = handleSubmit((v) =>
    mutation.mutate(v, { onSuccess: (r) => (r.me ? done() : setNeedCode(r.twoFactorRequired)) }));
  const err = mutation.error instanceof ApiError
    ? (kind === "login" && mutation.error.status === 401 ? "Invalid email or password" : mutation.error.message) : null;
  const passkeyErr = passkey.error && !passkeyCancelled(passkey.error) ? (passkey.error instanceof Error ? passkey.error.message : "Passkey sign-in failed.") : null;
  if (needCode) return <Shell><TwoFactorStep onDone={done} onBack={() => { setNeedCode(false); mutation.reset(); nav("/login", { replace: true }); }} /></Shell>;
  return (
    <Shell>
        <h1 className="display !font-semibold text-[26px] leading-tight tracking-tight sm:text-[32px]">{kind === "login" ? "Sign in" : "Create account"}</h1>
        <p className="mt-2 text-sm text-neutral-600">{kind === "login" ? "Pick up where you left off." : "Set up your account in a minute."}</p>
        <div className="mb-8 [@media(max-width:767px)_and_(max-height:799px)]:mb-5" />
        <SsoFirst kind={kind} from={from} />
        <form onSubmit={submit} className="space-y-4 [@media(max-width:767px)_and_(max-height:799px)]:space-y-3" noValidate>
          {kind === "register" && <Field label="Display name" required error={errors.displayName?.message}>{(id) => <Input id={id} className="!h-10" required autoComplete="name" {...register("displayName")} />}</Field>}
          <Field label="Email" required error={errors.email?.message}>{(id) => <Input id={id} className="!h-10" required type="email" autoComplete="email" {...register("email")} />}</Field>
          <Field label="Password" required error={errors.password?.message}>{(id) => <PasswordInput id={id} className="!h-10" required autoComplete={kind === "login" ? "current-password" : "new-password"} {...register("password")} />}</Field>
          {kind === "register" && !errors.password && <PasswordStrength value={password} />}
          {(err ?? googleErr) && <p role="alert" className="animate-fade text-sm text-red-600">{err ?? googleErr}</p>}
          <Button type="submit" variant="primary" disabled={mutation.isPending} className={`w-full mt-2 ${PILL}`}>{kind === "login" ? "Sign in" : "Register"}</Button>
        </form>
        {kind === "login" && passkeysSupported() && (
          <div className="mt-4 space-y-2">
            <Button className={`w-full ${PILL}`} disabled={passkey.isPending} onClick={() => passkey.mutate(undefined, { onSuccess: done })}>
              <Fingerprint size={16} />Sign in with a passkey
            </Button>
            {passkeyErr && <p role="alert" className="animate-fade text-sm text-red-600">{passkeyErr}</p>}
          </div>
        )}
        <p className="mt-6 text-center text-sm text-neutral-600">
          {kind === "login" ? <>No account? <Link className="text-link underline" to="/register">Register</Link></> : <>Have an account? <Link className="text-link underline" to="/login">Sign in</Link></>}
        </p>
    </Shell>
  );
}

/** Weak / medium / strong as the user types. Length and character variety count; the 8-character minimum is enforced on submit. */
function PasswordStrength({ value }: { value: string }) {
  if (!value) return null;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(value)).length;
  const points = (value.length >= 8 ? 1 : 0) + (value.length >= 12 ? 1 : 0) + (kinds >= 3 ? 1 : 0);
  const level = points <= 1 ? 0 : points === 2 ? 1 : 2;
  const label = ["Weak", "Medium", "Strong"][level];
  const fill = ["bg-danger", "bg-amber-500", "bg-green-600"][level];
  return (
    <div className="-mt-2 space-y-1.5">
      <div className="flex gap-1.5" aria-hidden>
        {[0, 1, 2].map((i) => <span key={i} className={`h-1 flex-1 rounded-full transition-colors duration-150 ${i <= level ? fill : "bg-neutral-200"}`} />)}
      </div>
      <p className="text-xs text-neutral-600" aria-live="polite">Password strength: <span className="font-medium text-neutral-900">{label}</span></p>
    </div>
  );
}

/** Google first, the way people expect SSO to sit. Shows nothing when Google isn't set up. */
function SsoFirst({ kind, from }: { kind: "login" | "register"; from: string }) {
  const google = useAuthProviders().data?.google;
  if (!google) return null;
  return (
    <div className="mb-6 space-y-4">
      <Button className={`w-full ${PILL}`} onClick={() => location.assign(api.auth.googleUrl("signin", from))}>
        <GoogleIcon />{kind === "login" ? "Continue with Google" : "Sign up with Google"}
      </Button>
      <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-wider text-neutral-500" aria-hidden>
        <span className="h-px flex-1 bg-neutral-200" />or<span className="h-px flex-1 bg-neutral-200" />
      </div>
    </div>
  );
}

/** The Composa mark (three shapes, in the text colour) and wordmark. */
function Brand({ className }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 text-[17px] font-medium tracking-tight ${className ?? ""}`}>
      <svg aria-hidden viewBox="0 0 28 28" className="size-7 shrink-0">
        <rect x="1" y="1" width="13" height="13" rx="4" fill="currentColor" />
        <circle cx="21" cy="8" r="6.5" fill="currentColor" opacity=".55" />
        <rect x="1" y="18" width="26" height="9" rx="4.5" fill="currentColor" opacity=".3" />
      </svg>
      Composa
    </div>
  );
}

/**
 * Split layout: a maroon brand panel (desktop) beside the form. The maroon is scoped to this
 * shell by overriding the theme variables, so buttons, links and focus rings pick it up without
 * touching the rest of the app.
 */
function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-dvh bg-[#d04200] lg:bg-canvas [--color-accent:#d04200] [--color-accent-hover:#b83a00] [--color-brand:#f54e00] [--color-link:#c23d00] [.dark_&]:bg-[#a33300] [.dark_&]:lg:bg-[#2b2a25] [.dark_&]:[--color-accent:#b83a00] [.dark_&]:[--color-accent-hover:#a33300] [.dark_&]:[--color-link:#ff8a7a] [.dark_&]:[--color-surface:#3a3933] [.dark_&]:[--color-neutral-300:#5c5a52] [.dark_&]:[--color-neutral-50:#45443d] [.dark_&]:[--color-neutral-100:#4a4940] [.dark_&]:[--color-neutral-200:#55534a] min-[1441px]:flex min-[1441px]:h-dvh min-[1441px]:min-h-0 min-[1441px]:items-center min-[1441px]:justify-center min-[1441px]:p-8">
      {/* Full-bleed up to 1440px. Wider (zoomed out) it becomes a fixed-size floating card. */}
      <div className="relative grid w-full lg:min-h-dvh lg:grid-cols-2 min-[1441px]:!min-h-0 min-[1441px]:!h-[780px] min-[1441px]:!max-h-[calc(100dvh_-_4rem)] min-[1441px]:max-w-6xl min-[1441px]:rounded-2xl min-[1441px]:shadow-[0_24px_64px_-24px_rgba(0,0,0,.35)]">
        {/* Tablet: the orange band on top. Desktop: the left half. */}
        <aside className="relative hidden overflow-hidden bg-[#d04200] text-white lg:flex lg:flex-col lg:justify-between lg:p-14 min-[1441px]:rounded-l-2xl">
          <Brand className="text-white" />
          <div className="relative z-10 max-w-lg animate-in md:mt-8 lg:mt-16">
            <h2 className="display !font-semibold text-[32px] leading-tight tracking-tight">Design systems, built together.</h2>
            <p className="mt-4 max-w-md text-[15px] text-white/90">Shape tokens, components and guidelines with your team, then publish versions everyone can trust.</p>
          </div>
          {/* Three product screenshots on desktop. Decorative, so empty alt text. */}
          <div className="relative z-10 mx-auto mt-14 hidden min-h-[300px] w-full max-w-lg flex-1 lg:block">
                        <img src="/auth-tokens.png" alt="" className="absolute left-0 top-0 w-[62%] -rotate-3 rounded-xl border border-white/20 shadow-xl" />
            <img src="/auth-components.png" alt="" className="absolute right-0 top-8 w-[62%] rotate-2 rounded-xl border border-white/20 shadow-xl" />
            <img src="/auth-preview.png" alt="" className="absolute bottom-0 left-[12%] w-[80%] rounded-xl border border-white/30 shadow-2xl" />
          </div>
          <div aria-hidden className="pointer-events-none absolute -bottom-32 -right-32 size-[420px] rounded-full border-[56px] border-[#f3c6c7]/15" />
        </aside>
        <main className="relative z-10 flex flex-col overflow-hidden px-6 sm:px-10 min-h-dvh md:justify-center lg:!min-h-0 lg:bg-canvas [.dark_&]:lg:bg-[#33322c] min-[1441px]:rounded-r-2xl">
          {/* Tablet: the same curve and headline as the desktop panel, on the orange page. */}
          <div aria-hidden className="pointer-events-none absolute -bottom-24 -right-40 size-[340px] rounded-full border-[48px] border-[#f3c6c7]/15 md:-bottom-28 md:-right-32 md:size-[420px] md:border-[56px] lg:hidden [@media(max-width:767px)_and_(max-height:679px)]:hidden" />
          <div className="order-last mx-auto mt-auto block w-full max-w-md px-1 pb-10 pt-10 text-white [@media(max-width:767px)_and_(max-height:799px)]:pb-5 [@media(max-width:767px)_and_(max-height:799px)]:pt-6 [@media(max-width:767px)_and_(max-height:679px)]:hidden lg:hidden md:mt-0 md:px-0 md:pb-0 md:pt-10">
            <h2 className="display text-[30px] leading-[1.05] tracking-tight md:text-[36px]">Design systems, built together.</h2>
            <p className="mt-3 text-[15px] text-white/90 [@media(max-width:767px)_and_(max-height:799px)]:hidden">Shape tokens, components and guidelines with your team, then publish versions everyone can trust.</p>
          </div>
          {/* Phone header. Tablet and desktop show the wordmark and toggle in the band or the corner instead. */}
          <header className="flex items-center justify-between pt-5 text-white md:absolute md:inset-x-0 md:top-0 md:mx-auto md:w-full md:max-w-md md:pt-10 lg:hidden [&_button]:border-white/40 [&_button]:bg-white/10 [&_button]:text-white hover:[&_button]:bg-white/20">
            <Brand className="text-white" />
            <ThemeToggle variant="secondary" />
          </header>
          {/* Tablet: the form card floats up over the bottom of the band. Desktop: plain. */}
          <div className="mx-auto mt-10 w-full max-w-sm animate-in rounded-2xl bg-surface p-6 shadow-xl [@media(max-width:767px)_and_(max-height:799px)]:mt-6 [@media(max-width:767px)_and_(max-height:799px)]:p-5 md:mt-0 md:max-w-md md:p-8 lg:my-auto lg:max-w-sm lg:rounded-none lg:bg-transparent lg:p-0 lg:py-8 lg:shadow-none">{children}</div>
        </main>
        {/* Theme toggle: the band's top row on tablet, the top-right corner on desktop. */}
        <div className="absolute inset-x-0 top-14 z-20 hidden h-7 items-center justify-end px-14 lg:flex">
          <ThemeToggle variant="secondary" />
        </div>
      </div>
    </div>
  );
}

/** Second step of a password sign-in when two-factor authentication is on. */
function TwoFactorStep({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const login = useTwoFactorLogin();
  const err = login.error instanceof ApiError ? (login.error.problem?.detail ?? login.error.message) : null;
  return (
    <>
      <h1 className="display mb-2 text-[26px] leading-tight">Two-factor authentication</h1>
      <p className="mb-6 text-sm text-neutral-600">{recovery ? "Enter one of the recovery codes you saved. Each works once." : "Enter the 6-digit code from your authenticator app."}</p>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); login.mutate(code.trim(), { onSuccess: onDone }); }}>
        <Field label={recovery ? "Recovery code" : "Authentication code"}>
          {(id) => <Input id={id} value={code} onChange={(e) => setCode(e.target.value)} autoFocus autoComplete="one-time-code"
            inputMode={recovery ? "text" : "numeric"} maxLength={recovery ? 20 : 6} placeholder={recovery ? "xxxxx-xxxxx" : "123456"} />}
        </Field>
        {err && <p role="alert" className="animate-fade text-sm text-red-600">{err}</p>}
        <Button type="submit" variant="primary" disabled={login.isPending || !code.trim()} className={`w-full ${PILL}`}>Verify</Button>
      </form>
      <div className="mt-4 flex justify-between text-sm">
        <button type="button" className="text-link underline" onClick={() => { setRecovery((r) => !r); setCode(""); login.reset(); }}>{recovery ? "Use an authenticator code" : "Use a recovery code"}</button>
        <button type="button" className="text-neutral-600 underline" onClick={onBack}>Back</button>
      </div>
    </>
  );
}
export const LoginPage = () => <AuthForm kind="login" />;
export const RegisterPage = () => <AuthForm kind="register" />;
