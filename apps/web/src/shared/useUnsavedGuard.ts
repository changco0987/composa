import { useEffect } from "react";
import { useBlocker } from "react-router";

/** Warns on in-app navigation (needs a data router) and on tab close while `dirty`, except during a save. `onDirty` is told of every change (see useEditBase). */
export function useUnsavedGuard(dirty: boolean, { saving = false, onDirty }: { saving?: boolean; onDirty?: (dirty: boolean) => void } = {}) {
  const warn = dirty && !saving;
  const blocker = useBlocker(warn);
  useEffect(() => {
    if (blocker.state === "blocked") {
      if (window.confirm("You have unsaved changes. Leave this page?")) blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);
  useEffect(() => {
    if (!warn) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [warn]);
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
}
