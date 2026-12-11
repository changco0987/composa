import { api } from "@composa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";

const key = (id: string) => [...k.draft(id), "assets"];
export const useAssets = (id: string) => useQuery({ queryKey: key(id), queryFn: () => api.draft.assets(id) });

export function useUploadAsset(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, group }: { file: File; group: string }) => api.draft.uploadAsset(id, file, group),
    onSuccess: () => { qc.invalidateQueries({ queryKey: key(id) }); qc.invalidateQueries({ queryKey: k.ds(id), exact: true }); },
  });
}
export function useDeleteAsset(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (aid: string) => api.draft.deleteAsset(id, aid),
    onSuccess: () => { qc.invalidateQueries({ queryKey: key(id) }); qc.invalidateQueries({ queryKey: k.ds(id), exact: true }); },
  });
}
