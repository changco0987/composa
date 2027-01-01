import { api } from "@composa/api-client";
import type { TokenDocument } from "@composa/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";

/** `release` lets the open editor take the saved or reloaded copy (see useEditBase). */
export function useSaveTokens(id: string, release: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { document: TokenDocument; version: number }) => api.draft.saveTokens(id, b),
    onSuccess: (r) => { release(); qc.setQueryData([...k.draft(id), "tokens"], r); qc.invalidateQueries({ queryKey: k.ds(id), exact: true }); },
    onError: (e) => handleMutationError(e, () => { release(); qc.invalidateQueries({ queryKey: [...k.draft(id), "tokens"] }); }),
  });
}
