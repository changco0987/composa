import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError } from "@composa/api-client";
import { Fingerprint } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { ThemeToggle } from "../../../shared/ThemeToggle.tsx";
import { Button, Card, Field, Input, PasswordInput } from "../../../shared/ui.tsx";
import { passkeyCancelled, passkeysSupported } from "../../../shared/webauthn.ts";
import { useAuthMutation, usePasskeySignIn, useTwoFactorLogin } from "../api/queries.ts";

const loginSchema = z.object({ email: z.string().email("Enter a valid email"), password: z.string().min(1, "Password is required") });
const registerSchema = loginSchema.extend({
  displayName: z.string().trim().min(1, "Name is required").max(100),
  password: z.string().min(8, "At least 8 characters").max(128),
});

function AuthForm({ kind }: { kind: "login" | "register" }) {
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const mutation = useAuthMutation(kind);
  const form = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(kind === "login" ? loginSchema : registerSchema) as never,
    defaultValues: { email: "", password: "", displayName: "" },
  });
  const { register, handleSubmit, formState: { errors } } = form;
  const [needCode, setNeedCode] = useState(false);
  const passkey = usePasskeySignIn();
  const done = () => nav(from, { replace: true });
  const submit = handleSubmit((v) =>
    mutation.mutate(v, { onSuccess: (r) => (r.me ? done() : setNeedCode(r.twoFactorRequired)) }));
  const err = mutation.error instanceof ApiError
    ? (kind === "login" && mutation.error.status === 401 ? "Invalid email or password" : mutation.error.message) : null;
  const passkeyErr = passkey.error && !passkeyCancelled(passkey.error) ? (passkey.error instanceof Error ? passkey.error.message : "Passkey sign-in failed.") : null;
  if (needCode) return <Shell><TwoFactorStep onDone={done} onBack={() => { setNeedCode(false); mutation.reset(); }} /></Shell>;
  return (
    <Shell>
        <h1 className="display mb-6 text-[26px] leading-tight">{kind === "login" ? "Sign in" : "Create account"}</h1>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {kind === "register" && <Field label="Display name" error={errors.displayName?.message}>{(id) => <Input id={id} autoComplete="name" {...register("displayName")} />}</Field>}
          <Field label="Email" error={errors.email?.message}>{(id) => <Input id={id} type="email" autoComplete="email" {...register("email")} />}</Field>
          <Field label="Password" error={errors.password?.message}>{(id) => <PasswordInput id={id} autoComplete={kind === "login" ? "current-password" : "new-password"} {...register("password")} />}</Field>
          {err && <p role="alert" className="animate-fade text-sm text-red-600">{err}</p>}
          <Button type="submit" variant="primary" disabled={mutation.isPending} className="w-full justify-center">{kind === "login" ? "Sign in" : "Register"}</Button>
        </form>
        {kind === "login" && passkeysSupported() && (
          <div className="mt-4 border-t border-neutral-200 pt-4">
            <Button className="w-full justify-center" disabled={passkey.isPending} onClick={() => passkey.mutate(undefined, { onSuccess: done })}>
              <Fingerprint size={16} />Sign in with a passkey
            </Button>
            {passkeyErr && <p role="alert" className="animate-fade mt-2 text-sm text-red-600">{passkeyErr}</p>}
          </div>
        )}
        <p className="mt-4 text-sm text-neutral-600">
          {kind === "login" ? <>No account? <Link className="text-link underline" to="/register">Register</Link></> : <>Have an account? <Link className="text-link underline" to="/login">Sign in</Link></>}
        </p>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="fixed right-3 top-3 z-10"><ThemeToggle /></div>
      <div className="mx-auto w-full max-w-sm animate-in px-4 pb-12 pt-16 sm:pt-24">
        <div className="mb-8 flex items-center gap-2 text-[17px] font-medium tracking-tight">
          <span aria-hidden className="grid size-7 place-items-center rounded-md bg-brand text-sm font-semibold text-white">C</span>Composa
        </div>
        <Card>{children}</Card>
      </div>
    </>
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
        <Button type="submit" variant="primary" disabled={login.isPending || !code.trim()} className="w-full justify-center">Verify</Button>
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
