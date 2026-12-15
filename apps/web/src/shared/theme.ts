import { useSyncExternalStore } from "react";

export type ThemePref = "system" | "light" | "dark";
const KEY = "composa.theme";
const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
const listeners = new Set<() => void>();

export function getThemePref(): ThemePref {
  const v = localStorage.getItem(KEY);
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
  if (p === "system") localStorage.removeItem(KEY); else localStorage.setItem(KEY, p);
  applyTheme();
}

export function useTheme() {
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
  const pref = useSyncExternalStore(subscribe, getThemePref);
  const dark = useSyncExternalStore(subscribe, isDark);
  return { pref, dark };
}
