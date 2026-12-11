import { api } from "@composa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";

export const useDesignSystems = (scope: "mine" | "shared") => useQuery({ queryKey: k.list(scope), queryFn: () => api.designSystems.list(scope) });

export function useCreateDesignSystem() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.designSystems.create, onSuccess: () => qc.invalidateQueries({ queryKey: ["design-systems"] }) });
}
export function useImportDesignSystem() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.designSystems.import, onSuccess: () => qc.invalidateQueries({ queryKey: ["design-systems"] }) });
}
export function useUpdateDesignSystem(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { name: string; description: string; version: number }) => api.designSystems.update(id, b),
    onSuccess: (ds) => { qc.setQueryData(k.ds(id), ds); qc.invalidateQueries({ queryKey: ["design-systems"] }); },
    onError: (e) => handleMutationError(e, () => qc.invalidateQueries({ queryKey: k.ds(id) })),
  });
}
export function useDeleteDesignSystem(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.designSystems.remove(id), onSuccess: () => { qc.removeQueries({ queryKey: k.ds(id) }); qc.invalidateQueries({ queryKey: ["design-systems"] }); } });
}
