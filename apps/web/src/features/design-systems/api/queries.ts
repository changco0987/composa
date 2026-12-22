import { api, type DesignSystemSummary, type ListScope } from "@composa/api-client";
import { replaceTokens, type ImportedTokens } from "@composa/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";

export const useDesignSystems = (scope: ListScope) => useQuery({ queryKey: k.list(scope), queryFn: () => api.designSystems.list(scope) });

/** Optimistically reorders the cached list, then saves; afterwards the server's order is reloaded. */
export function useSaveOrder(scope: ListScope) {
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
  return useMutation({ mutationFn: ({ file, name }: { file: File; name?: string }) => api.designSystems.import(file, name), onSuccess: () => qc.invalidateQueries({ queryKey: ["design-systems"] }) });
}

/** A new design system whose tokens come from another tool's token file. */
export function useCreateFromTokens() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, tokens }: { name: string; tokens: ImportedTokens }) => {
      const ds = await api.designSystems.create({ name });
      try {
        const current = await api.draft.tokens(ds.id);
        await api.draft.saveTokens(ds.id, { document: replaceTokens(current.document as Record<string, unknown>, tokens) as never, version: current.version });
        return ds;
      } catch (e) {
        await api.designSystems.remove(ds.id).catch(() => {}); // don't leave an empty design system behind
        throw e;
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["design-systems"] }),
  });
}

export function useCopyDesignSystem(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { name?: string; release?: number }) => api.designSystems.copy(id, b),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["design-systems"] }),
  });
}

/** Replaces the whole draft from a zip; everything about the draft is reloaded afterwards. */
export function useImportIntoDraft(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, draftChangedAt }: { file: File; draftChangedAt: string }) => api.designSystems.importIntoDraft(id, file, draftChangedAt),
    onSuccess: () => qc.invalidateQueries({ queryKey: k.ds(id) }),
  });
}
export function useUpdateDesignSystem(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { name: string; description: string; version: number }) => api.designSystems.update(id, b),
    onSuccess: (ds) => { qc.setQueryData(k.ds(id), ds); qc.invalidateQueries({ queryKey: ["design-systems"] }); },
    onError: (e) => handleMutationError(e, () => qc.invalidateQueries({ queryKey: k.ds(id) })),
  });
}
/** Archive (true) or restore (false); the summary everywhere picks up archivedAt, and the home lists reload. */
export function useSetArchived(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (archived: boolean) => api.designSystems.setArchived(id, archived),
    onSuccess: (ds) => { qc.setQueryData(k.ds(id), ds); void qc.invalidateQueries({ queryKey: ["design-systems"] }); },
    onError: (e) => handleMutationError(e),
  });
}
export function useDeleteDesignSystem(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.designSystems.remove(id), onSuccess: () => { qc.removeQueries({ queryKey: k.ds(id) }); qc.invalidateQueries({ queryKey: ["design-systems"] }); } });
}
