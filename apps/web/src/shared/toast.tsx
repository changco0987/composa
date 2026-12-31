import * as Toast from "@radix-ui/react-toast";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

interface Item { id: number; title: string; action?: { label: string; onClick: () => void } }
let items: Item[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** How long a toast stays, unless the pointer or keyboard focus is on it. */
export const TOAST_MS = 8000;

export function toast(title: string, action?: Item["action"]) {
  items = [...items, { id: nextId++, title, action }];
  emit();
}
const dismiss = (id: number) => { items = items.filter((i) => i.id !== id); emit(); };

/**
 * One toast with a bar that shrinks over its time. The timer is the bar's own animation (Web Animations, so the
 * reduced-motion CSS that shortens CSS animations can't make toasts vanish at once); hover or focus pauses it.
 * Radix keeps its timer off (Infinity): it also pauses whenever the window loses focus, which looked like a stuck toast.
 */
function ToastItem({ t }: { t: Item }) {
  const [open, setOpen] = useState(true);
  // Closed (timer, swipe or Escape): drop it once the fade-out has played.
  useEffect(() => { if (open) return; const h = setTimeout(() => dismiss(t.id), 400); return () => clearTimeout(h); }, [open, t.id]);
  const bar = useRef<HTMLDivElement>(null);
  const timer = useRef<Animation | null>(null);
  useEffect(() => {
    const a = bar.current?.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: TOAST_MS, easing: "linear", fill: "forwards" });
    if (!a) return;
    timer.current = a;
    a.onfinish = () => setOpen(false);
    return () => a.cancel();
  }, []);
  const pause = () => timer.current?.pause();
  const resume = () => { if (timer.current?.playState === "paused") timer.current.play(); };
  return (
    <Toast.Root open={open} duration={Infinity} onOpenChange={setOpen}
      onPointerEnter={pause} onPointerLeave={resume} onFocus={pause} onBlur={resume}
      className="relative overflow-hidden rounded-xl border border-neutral-300 bg-surface shadow-lg data-[state=open]:animate-toast data-[state=closed]:animate-fade-out data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=end]:animate-fade-out">
      <div className="flex items-center gap-3 p-3 pb-4 pl-4">
        <Toast.Title className="flex-1 text-sm">{t.title}</Toast.Title>
        {t.action && (
          <Toast.Action altText={t.action.label} asChild>
            <button onClick={t.action.onClick} className="h-9 shrink-0 rounded-lg bg-accent px-3 text-sm font-medium text-white transition-colors hover:bg-accent-hover">{t.action.label}</button>
          </Toast.Action>
        )}
      </div>
      <div ref={bar} aria-hidden data-testid="toast-timer" className="absolute inset-x-0 bottom-0 h-1 origin-left bg-accent/70" />
    </Toast.Root>
  );
}

export function Toaster() {
  const list = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => items);
  return (
    <Toast.Provider>
      {list.map((t) => <ToastItem key={t.id} t={t} />)}
      {/* Clear of the screen edge (and of a phone's home indicator). */}
      <Toast.Viewport className="fixed inset-x-4 bottom-[max(1.5rem,calc(env(safe-area-inset-bottom)+1rem))] z-50 flex flex-col gap-2 outline-none sm:left-auto sm:right-6 sm:w-96" />
    </Toast.Provider>
  );
}
