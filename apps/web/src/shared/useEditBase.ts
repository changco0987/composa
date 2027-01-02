import { useCallback, useState } from "react";

/**
 * The saved copy an open editor works from. While the editor has unsaved edits it stays put, even if a refetch brings a
 * newer copy, so the text survives and saving it still sends the version it was based on (a conflict, not an overwrite).
 * Pass `setDirty` to the editor's useUnsavedGuard and mount the editor with `key`: it changes when the editor should
 * start over from `base`. After a successful save call `saved`: the editor moves onto the saved copy without starting
 * over, so text typed while the save was in progress stays. Call `release` to give up the edits (reload, import).
 */
export function useEditBase<T>(latest: T) {
  const [base, setBase] = useState(latest);
  const [dirty, setDirty] = useState(false);
  const [key, setKey] = useState(0);
  const [adopt, setAdopt] = useState(false);
  if (base !== latest && (adopt || !dirty)) {
    setBase(latest);
    if (adopt) setAdopt(false);
    else setKey((n) => n + 1);
  }
  const release = useCallback(() => setDirty(false), []);
  const saved = useCallback(() => setAdopt(true), []);
  return { base, key, setDirty, release, saved };
}
