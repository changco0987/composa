import * as Toast from "@radix-ui/react-toast";
import { useSyncExternalStore } from "react";

interface Item { id: number; title: string; action?: { label: string; onClick: () => void } }
let items: Item[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(title: string, action?: Item["action"]) {
  items = [...items, { id: nextId++, title, action }];
  emit();
}
const dismiss = (id: number) => { items = items.filter((i) => i.id !== id); emit(); };

export function Toaster() {
  const list = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => items);
  return (
    <Toast.Provider duration={8000}>
      {list.map((t) => (
        <Toast.Root key={t.id} onOpenChange={(o) => !o && dismiss(t.id)} className="flex items-center gap-3 rounded-xl border border-neutral-300 bg-surface p-3 pl-4 data-[state=open]:animate-toast data-[state=closed]:animate-fade-out data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=end]:animate-fade-out">
          <Toast.Title className="flex-1 text-sm">{t.title}</Toast.Title>
          {t.action && (
            <Toast.Action altText={t.action.label} asChild>
              <button onClick={t.action.onClick} className="h-9 shrink-0 rounded-lg bg-accent px-3 text-sm font-medium text-white transition-colors hover:bg-accent-hover">{t.action.label}</button>
            </Toast.Action>
          )}
        </Toast.Root>
      ))}
      <Toast.Viewport className="fixed inset-x-4 bottom-4 z-50 flex flex-col gap-2 outline-none sm:left-auto sm:w-96" />
    </Toast.Provider>
  );
}
