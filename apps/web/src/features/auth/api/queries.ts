import { api } from "@composa/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";

export { useMe } from "../../../shared/api/hooks.ts";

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
