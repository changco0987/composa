import { api, type MeDto } from "@composa/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { getPasskey } from "../../../shared/webauthn.ts";

export { useMe } from "../../../shared/api/hooks.ts";

/** Signed in (`me`), or the password was right but a two-factor code is still needed (`me` null). */
export function useAuthMutation(kind: "login" | "register") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (b: { email: string; password: string; displayName?: string }): Promise<{ me: MeDto | null; twoFactorRequired: boolean }> =>
      kind === "login" ? api.auth.login(b) : { me: await api.auth.register({ ...b, displayName: b.displayName ?? "" }), twoFactorRequired: false },
    onSuccess: (r) => { if (r.me) qc.setQueryData(k.me, r.me); },
  });
}

export function useTwoFactorLogin() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.auth.loginTwoFactor, onSuccess: (me) => qc.setQueryData(k.me, me) });
}

export function usePasskeySignIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => api.auth.passkeySignIn(await getPasskey(await api.auth.passkeySignInOptions())),
    onSuccess: (me) => qc.setQueryData(k.me, me),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.auth.logout, onSuccess: () => { qc.clear(); qc.setQueryData(k.me, null); } });
}
