import { api, type DocPageInput } from "@composa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";

const key = (id: string) => [...k.draft(id), "docs"];
export const useDocs = (id: string) => useQuery({ queryKey: key(id), queryFn: () => api.draft.docs(id) });

function useInvalidate(id: string) {
  const qc = useQueryClient();
  return () => { qc.invalidateQueries({ queryKey: k.ds(id), exact: true }); return qc.invalidateQueries({ queryKey: key(id) }); };
}
/** `release` lets the open editor take the saved or reloaded copy (see useEditBase). */
export function useSaveDoc(id: string, release: () => void) {
  const inv = useInvalidate(id);
  return useMutation({
    mutationFn: ({ pageId, version, input }: { pageId?: string; version?: number; input: DocPageInput }) =>
      pageId ? api.draft.updateDoc(id, pageId, { ...input, version: version! }) : api.draft.createDoc(id, input),
    onSuccess: () => { release(); return inv(); }, // wait for the new version, so editing again starts from it
    onError: (e) => handleMutationError(e, () => { release(); inv(); }),
  });
}
export function useDeleteDoc(id: string) {
  const inv = useInvalidate(id);
  return useMutation({ mutationFn: (pid: string) => api.draft.deleteDoc(id, pid), onSuccess: () => void inv(), onError: (e) => handleMutationError(e) });
}
