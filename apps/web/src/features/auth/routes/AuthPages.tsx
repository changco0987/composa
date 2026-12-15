import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError } from "@composa/api-client";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { ThemeToggle } from "../../../shared/ThemeToggle.tsx";
import { Button, Card, Field, Input, PasswordInput } from "../../../shared/ui.tsx";
import { useAuthMutation } from "../api/queries.ts";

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
  const submit = handleSubmit((v) =>
    mutation.mutate(v, { onSuccess: () => nav(from, { replace: true }) }));
  const err = mutation.error instanceof ApiError
    ? (kind === "login" && mutation.error.status === 401 ? "Invalid email or password" : mutation.error.message) : null;
  return (
    <div className="mx-auto mt-24 w-96 max-w-[92vw]">
      <div className="fixed right-3 top-3"><ThemeToggle /></div>
      <Card>
        <h1 className="mb-4 text-xl font-semibold">{kind === "login" ? "Sign in" : "Create account"}</h1>
        <form onSubmit={submit} className="space-y-3" noValidate>
          {kind === "register" && <Field label="Display name" error={errors.displayName?.message}>{(id) => <Input id={id} autoComplete="name" {...register("displayName")} />}</Field>}
          <Field label="Email" error={errors.email?.message}>{(id) => <Input id={id} type="email" autoComplete="email" {...register("email")} />}</Field>
          <Field label="Password" error={errors.password?.message}>{(id) => <PasswordInput id={id} autoComplete={kind === "login" ? "current-password" : "new-password"} {...register("password")} />}</Field>
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <Button type="submit" variant="primary" disabled={mutation.isPending} className="w-full justify-center">{kind === "login" ? "Sign in" : "Register"}</Button>
        </form>
        <p className="mt-3 text-sm text-neutral-600">
          {kind === "login" ? <>No account? <Link className="text-accent underline" to="/register">Register</Link></> : <>Have an account? <Link className="text-accent underline" to="/login">Sign in</Link></>}
        </p>
      </Card>
    </div>
  );
}
export const LoginPage = () => <AuthForm kind="login" />;
export const RegisterPage = () => <AuthForm kind="register" />;
