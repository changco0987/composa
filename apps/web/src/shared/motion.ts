import { useSyncExternalStore } from "react";

// "Reduce motion" for this browser, on top of the OS setting (index.css treats .reduce-motion like prefers-reduced-motion).
const KEY = "composa.motion";
const listeners = new Set<() => void>();
let memory = false; // when storage is blocked

export function getReduceMotion(): boolean {
  try { return localStorage.getItem(KEY) === "reduce"; } catch { return memory; }
}

export function applyMotion() {
  document.documentElement.classList.toggle("reduce-motion", getReduceMotion());
  listeners.forEach((l) => l());
}

export function setReduceMotion(on: boolean) {
  memory = on;
  try { if (on) localStorage.setItem(KEY, "reduce"); else localStorage.removeItem(KEY); } catch { /* not persisted */ }
  applyMotion();
}

export const useReduceMotion = () =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getReduceMotion);
