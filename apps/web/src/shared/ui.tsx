import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ChevronDown, CircleHelp, Eye, EyeOff, X } from "lucide-react";
import { Link } from "react-router";
import { forwardRef, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "danger" | "ghost";
const variants: Record<Variant, string> = {
  primary: "bg-accent text-white hover:bg-accent-hover",
  secondary: "bg-surface text-neutral-900 border border-neutral-300 hover:border-neutral-400 hover:bg-neutral-100",
  danger: "bg-danger text-white hover:bg-danger-hover",
  ghost: "text-neutral-700 hover:bg-neutral-200 hover:text-neutral-900",
};

/** The button look, also for links that should look like buttons (a <button> inside a link is two tab stops). */
export const buttonClass = (variant: Variant = "secondary", className?: string) =>
  cx("inline-flex h-10 shrink-0 select-none items-center gap-1.5 whitespace-nowrap rounded-lg px-4 text-sm font-medium transition-[background-color,border-color,color,scale] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50", variant === "ghost" && "px-3", variants[variant], className);

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }>(
  ({ variant = "secondary", className, type = "button", ...p }, ref) => <button ref={ref} type={type} {...p} className={buttonClass(variant, className)} />,
);

// Full width unless the caller sets a width: two width classes would conflict, and CSS order (not class order) picks the winner.
const field = (className?: string) =>
  cx("min-w-0 rounded-lg border border-neutral-300 bg-surface px-3 text-sm text-neutral-900 placeholder:text-neutral-400 transition-colors duration-150 hover:border-neutral-400 focus:border-neutral-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-brand read-only:bg-neutral-50 aria-invalid:border-danger", !/(^|\s)(w-|flex-1)/.test(className ?? "") && "w-full", className);
const control = (className?: string) => field(cx("h-11 sm:h-10", className));
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} {...p} className={control(className)} />);
/** Password field with a show/hide button inside it. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(({ className, ...p }, ref) => {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input ref={ref} {...p} type={shown ? "text" : "password"} className={control(cx("pr-10", className))} />
      <button type="button" aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} onClick={() => setShown((s) => !s)}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-neutral-500 transition-colors hover:text-neutral-900">
        {shown ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => <textarea ref={ref} {...p} className={field(cx("py-2.5", className))} />);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...p }, ref) => <select ref={ref} {...p} className={control(className)} />);

/** Label + control + error. `children` receives the generated id and must put it on the control. */
export function Field({ label, error, required, children }: { label: string; error?: string; required?: boolean; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-neutral-800">{label}{required && <span aria-hidden className="ml-0.5 text-brand">*</span>}</label>
      {children(id)}
      {error && <p role="alert" className="animate-fade text-sm text-red-600">{error}</p>}
    </div>
  );
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "green" | "amber" | "red" | "blue" }) {
  const tones = { neutral: "bg-neutral-200 text-neutral-900", green: "bg-green-100 text-green-900", amber: "bg-amber-100 text-amber-900", red: "bg-red-100 text-red-900", blue: "bg-indigo-100 text-indigo-900" };
  return <span className={cx("inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase leading-none tracking-[0.08em]", tones[tone])}>{children}</span>;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-xl border border-neutral-200 bg-surface p-4 sm:p-6", className)}>{children}</div>;
}

export function Modal({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-fade data-[state=closed]:animate-fade-out" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[28rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-neutral-300 bg-surface p-5 sm:p-6 data-[state=open]:animate-pop data-[state=closed]:animate-fade-out">
          <Dialog.Title className="pr-8 text-[22px] font-normal leading-snug tracking-tight">{title}</Dialog.Title>
          {description ? <Dialog.Description className="text-sm text-neutral-600 mt-1">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
          <div className="mt-4">{children}</div>
          <Dialog.Close asChild><button aria-label="Close" className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"><X size={16} /></button></Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, onConfirm, busy, danger }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description: string; confirmLabel: string; onConfirm: () => void; busy?: boolean; danger?: boolean;
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title} description={description}>
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant={danger ? "danger" : "primary"} disabled={busy} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

/** Shimmering placeholder rows; screen readers hear the label. */
export const Loading = ({ label = "Loading…" }: { label?: string }) => (
  <div role="status" className="animate-fade space-y-3 py-4" aria-live="polite">
    <span className="sr-only">{label}</span>
    <div aria-hidden className="skeleton h-5 w-1/3 rounded-md" />
    <div aria-hidden className="skeleton h-4 w-2/3 rounded-md" />
    <div aria-hidden className="skeleton h-4 w-1/2 rounded-md" />
  </div>
);
export const ErrorBox = ({ error }: { error: unknown }) => <p role="alert" className="animate-fade rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error instanceof Error ? error.message : "Something went wrong"}</p>;
/** Page heading. `back` adds a link to the parent page ("← Components"); relative paths like ".." resolve against the URL. */
export const PageTitle = ({ children, actions, back }: { children: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) => (
  <div className="mb-6">
    {back && (
      <Link to={back.to} relative="path" className="mb-2 inline-flex items-center gap-1 rounded text-sm text-neutral-600 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <ArrowLeft size={14} aria-hidden />{back.label}
      </Link>
    )}
    <div className="flex flex-wrap items-end justify-between gap-3"><h1 className="display text-[26px] leading-tight sm:text-[36px]">{children}</h1>{actions && <div className="flex flex-wrap gap-2">{actions}</div>}</div>
  </div>
);

/** Collapsed "how to" help for a page or section; native <details>, so it works with keyboard and screen readers as is. */
export const HowTo = ({ title = "How to use this page", children }: { title?: string; children: ReactNode }) => (
  <details className="group mb-4 rounded-xl border border-neutral-200 bg-surface text-sm">
    <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 font-medium text-neutral-700 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
      <CircleHelp size={16} aria-hidden />{title}<ChevronDown size={16} aria-hidden className="ml-auto transition-transform group-open:rotate-180" />
    </summary>
    <div className="space-y-2 border-t border-neutral-200 px-4 py-3 leading-relaxed text-neutral-700 [&_code]:rounded [&_code]:bg-neutral-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[12px] [&_dt]:font-semibold [&_dt]:text-neutral-900 [&_dd]:mb-2 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
      {children}
    </div>
  </details>
);
