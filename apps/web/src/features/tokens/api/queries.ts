import { api } from "@composa/api-client";
import type { TokenDocument } from "@composa/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";

/** `saved` moves the open editor onto the saved copy, `release` onto the reloaded one (see useEditBase). */
export function useSaveTokens(id: string, { saved, release }: { saved: () => void; release: () => void }) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { document: TokenDocument; version: number }) => api.draft.saveTokens(id, b),
    onSuccess: (r) => { saved(); qc.setQueryData([...k.draft(id), "tokens"], r); qc.invalidateQueries({ queryKey: k.ds(id), exact: true }); },
    onError: (e) => handleMutationError(e, () => { release(); qc.invalidateQueries({ queryKey: [...k.draft(id), "tokens"] }); }),
  });
}
