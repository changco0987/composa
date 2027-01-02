import { api, type ComponentInput } from "@composa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";

const key = (id: string) => [...k.draft(id), "components"];

export const useComponents = (id: string) => useQuery({ queryKey: key(id), queryFn: () => api.draft.components(id) });

function useInvalidate(id: string) {
  const qc = useQueryClient();
  return () => { qc.invalidateQueries({ queryKey: k.ds(id), exact: true }); return qc.invalidateQueries({ queryKey: key(id) }); };
}

/** `release` lets the open editor take the saved or reloaded copy (see useEditBase). */
export function useSaveComponent(id: string, release: () => void) {
  const inv = useInvalidate(id);
  return useMutation({
    mutationFn: ({ componentId, version, input }: { componentId?: string; version?: number; input: ComponentInput }) =>
      componentId ? api.draft.updateComponent(id, componentId, { ...input, version: version! }) : api.draft.createComponent(id, input),
    onSuccess: () => { release(); return inv(); }, // wait for the new version, so editing again starts from it
    onError: (e) => handleMutationError(e, () => { release(); inv(); }),
  });
}

export function useDeleteComponent(id: string) {
  const inv = useInvalidate(id);
  return useMutation({ mutationFn: (cid: string) => api.draft.deleteComponent(id, cid), onSuccess: () => void inv(), onError: (e) => handleMutationError(e) });
}

export function useSaveStyles(id: string, { saved, release }: { saved: () => void; release: () => void }) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { css: string; version: number }) => api.draft.saveStyles(id, b),
    onSuccess: (r) => { saved(); qc.setQueryData([...k.draft(id), "styles"], r); qc.invalidateQueries({ queryKey: k.ds(id), exact: true }); },
    onError: (e) => handleMutationError(e, () => { release(); qc.invalidateQueries({ queryKey: [...k.draft(id), "styles"] }); }),
  });
}
