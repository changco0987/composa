import { useSyncExternalStore } from "react";

export type ThemePref = "system" | "light" | "dark";
const KEY = "composa.theme";
const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
const listeners = new Set<() => void>();

// Storage can throw (blocked site data); the theme must never stop the app from rendering.
const store = {
  get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  set: (v: string | null) => { try { if (v === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch { /* not persisted */ } },
};
let memory: ThemePref | null = null; // keeps the choice for this tab when storage is unavailable

export function getThemePref(): ThemePref {
  const v = store.get() ?? memory;
  return v === "light" || v === "dark" ? v : "system";
}
const isDark = () => { const p = getThemePref(); return p === "dark" || (p === "system" && !!media?.matches); };

/** Puts `.dark` on <html> (see index.css). Call once before the first render. */
export function applyTheme() {
  document.documentElement.classList.toggle("dark", isDark());
  listeners.forEach((l) => l());
}
media?.addEventListener("change", applyTheme);

export function setThemePref(p: ThemePref) {
  memory = p;
  store.set(p === "system" ? null : p);
  applyTheme();
}

export function useTheme() {
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
  const pref = useSyncExternalStore(subscribe, getThemePref);
  const dark = useSyncExternalStore(subscribe, isDark);
  return { pref, dark };
}
