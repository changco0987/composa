import { api, ApiError } from "@composa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";

export function useMe() {
  return useQuery({
    queryKey: k.me,
    queryFn: async () => { try { return await api.auth.me(); } catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e; } },
    staleTime: 60_000,
  });
}

export function useAuthMutation(kind: "login" | "register") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { email: string; password: string; displayName?: string }) =>
      kind === "login" ? api.auth.login(b) : api.auth.register({ ...b, displayName: b.displayName ?? "" }),
    onSuccess: (u) => qc.setQueryData(k.me, u),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.auth.logout, onSuccess: () => { qc.clear(); qc.setQueryData(k.me, null); } });
}
