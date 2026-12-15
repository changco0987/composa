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
        <Toast.Root key={t.id} onOpenChange={(o) => !o && dismiss(t.id)} className="rounded-lg border border-neutral-300 bg-surface p-3 shadow-lg flex items-center gap-3">
          <Toast.Title className="text-sm">{t.title}</Toast.Title>
          {t.action && (
            <Toast.Action altText={t.action.label} asChild>
              <button onClick={t.action.onClick} className="rounded-lg bg-accent px-2 py-1 text-sm text-white">{t.action.label}</button>
            </Toast.Action>
          )}
        </Toast.Root>
      ))}
      <Toast.Viewport className="fixed bottom-4 right-4 z-50 flex w-96 max-w-[92vw] flex-col gap-2" />
    </Toast.Provider>
  );
}
