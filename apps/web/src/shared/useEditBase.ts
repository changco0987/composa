import { useCallback, useState } from "react";

/**
 * The saved copy an open editor works from. While the editor has unsaved edits it stays put, even if a refetch brings a
 * newer copy, so the text survives and saving it still sends the version it was based on (a conflict, not an overwrite).
 * Pass `setDirty` to the editor's useUnsavedGuard, and call `release` when the edits are saved or given up.
 */
export function useEditBase<T>(latest: T) {
  const [base, setBase] = useState(latest);
  const [dirty, setDirty] = useState(false);
  if (!dirty && base !== latest) setBase(latest);
  const release = useCallback(() => setDirty(false), []);
  return { base: dirty ? base : latest, setDirty, release };
}
