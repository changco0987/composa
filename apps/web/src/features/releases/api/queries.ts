import { api } from "@composa/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";

export function usePublish(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (notes: string) => api.releases.publish(id, notes),
    onSuccess: () => qc.invalidateQueries({ queryKey: k.ds(id), predicate: (q) => q.queryKey[2] !== "draft" }), // publish doesn't change the draft; refetching it would reset open editors
    onError: (e) => handleMutationError(e),
  });
}

export function useRestore(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (n: number) => api.releases.restore(id, n),
    onSuccess: () => { qc.invalidateQueries({ queryKey: k.draft(id) }); qc.invalidateQueries({ queryKey: k.ds(id), exact: true }); },
    onError: (e) => handleMutationError(e),
  });
}
