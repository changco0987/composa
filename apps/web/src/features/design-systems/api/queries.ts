import { api, type DesignSystemSummary } from "@composa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";

export const useDesignSystems = (scope: "mine" | "shared") => useQuery({ queryKey: k.list(scope), queryFn: () => api.designSystems.list(scope) });

/** Optimistically reorders the cached list, then saves; afterwards the server's order is reloaded. */
export function useSaveOrder(scope: "mine" | "shared") {
  const qc = useQueryClient();
  return useMutation({
    scope: { id: `ds-order-${scope}` }, // saves run one at a time, in drag order: no out-of-order commits or deadlocks between them
    mutationFn: (list: DesignSystemSummary[]) => api.designSystems.saveOrder(list.map((d) => d.id)),
    onMutate: (list) => { void qc.cancelQueries({ queryKey: k.list(scope) }); qc.setQueryData(k.list(scope), list); },
    onError: (e) => handleMutationError(e),
    onSettled: () => { if (qc.isMutating({ predicate: (m) => m.options.scope?.id === `ds-order-${scope}` }) <= 1) void qc.invalidateQueries({ queryKey: k.list(scope) }); },
  });
}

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
