import { api, type MemberRole, type Visibility } from "@composa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";

const key = (id: string) => [...k.ds(id), "members"];
export const useMembers = (id: string) => useQuery({ queryKey: key(id), queryFn: () => api.designSystems.members(id) });
export const useUserSearch = (q: string) => useQuery({ queryKey: ["users", q], queryFn: () => api.auth.searchUsers(q), enabled: q.length >= 2 });

export function useSetMember(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (b: { userId: string; role: MemberRole }) => api.designSystems.setMember(id, b.userId, b.role), onSuccess: () => qc.invalidateQueries({ queryKey: key(id) }), onError: (e) => handleMutationError(e) });
}
export function useRemoveMember(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (userId: string) => api.designSystems.removeMember(id, userId), onSuccess: () => qc.invalidateQueries({ queryKey: key(id) }), onError: (e) => handleMutationError(e) });
}
export function useTransferOwnership(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.designSystems.transferOwnership(id, userId),
    onSuccess: (ds) => { qc.setQueryData(k.ds(id), ds); qc.invalidateQueries({ queryKey: key(id) }); qc.invalidateQueries({ queryKey: ["design-systems"] }); },
    onError: (e) => handleMutationError(e),
  });
}
export function useSetVisibility(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (v: Visibility) => api.designSystems.setVisibility(id, v), onSuccess: (ds) => qc.setQueryData(k.ds(id), ds), onError: (e) => handleMutationError(e) });
}
