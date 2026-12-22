import { api, type ApiKeyScope, type MeDto } from "@composa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { k } from "../../../shared/api/keys.ts";
import { handleMutationError } from "../../../shared/errors.ts";
import { createPasskey } from "../../../shared/webauthn.ts";

const key = ["api-keys"];
export const useApiKeys = () => useQuery({ queryKey: key, queryFn: api.apiKeys.list });

function useKeyMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: key }), onError: (e) => handleMutationError(e) });
}
export const useCreateApiKey = () => useKeyMutation((b: { name: string; scope: ApiKeyScope; expiresInDays: number; currentPassword?: string }) => api.apiKeys.create(b));
export const useRotateApiKey = () => useKeyMutation((b: { id: string; graceHours: number; currentPassword?: string }) => api.apiKeys.rotate(b.id, b.graceHours, b.currentPassword));
export const useRevokeApiKey = () => useKeyMutation((id: string) => api.apiKeys.revoke(id));

// Account settings: each returns the fresh user, which replaces the cached "me".
function useMeMutation<V>(fn: (v: V) => Promise<MeDto>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: (me) => { qc.setQueryData(k.me, me); qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "me" }); } });
}
export const useUpdateProfile = () => useMeMutation((b: { displayName?: string; showPresence?: boolean }) => api.auth.updateProfile(b));
export const useChangeEmail = () => useMeMutation((b: { email: string; currentPassword: string }) => api.auth.changeEmail(b));
export const useUploadAvatar = () => useMeMutation((image: Blob) => api.auth.uploadAvatar(image));
export const useDeleteAvatar = () => useMeMutation(() => api.auth.deleteAvatar());
export function useChangePassword() {
  const qc = useQueryClient();
  // Setting a first password changes `hasPassword`.
  return useMutation({ mutationFn: (b: { currentPassword: string; newPassword: string }) => api.auth.changePassword(b), onSuccess: () => qc.invalidateQueries({ queryKey: k.me }) });
}

export const useGoogleConnect = () => useMutation({ mutationFn: api.auth.googleConnect });

export function useGoogleDisconnect() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.auth.googleDisconnect, onSuccess: () => qc.invalidateQueries({ queryKey: k.me }) });
}
export const useSignOutOthers = () => useMutation({ mutationFn: api.auth.signOutOthers });
export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (password: string) => api.auth.deleteAccount(password), onSuccess: () => { qc.clear(); qc.setQueryData(k.me, null); } });
}

// ---- Sign-in security: two-factor authentication and passkeys ----
const passkeysKey = ["passkeys"];
export const usePasskeys = () => useQuery({ queryKey: passkeysKey, queryFn: api.auth.passkeys });

export function useAddPasskey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, password }: { name: string; password: string }) =>
      api.auth.addPasskey({ name, credential: await createPasskey(await api.auth.passkeyOptions(password)) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: passkeysKey }),
  });
}

export function useDeletePasskey() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.auth.deletePasskey, onSettled: () => qc.invalidateQueries({ queryKey: passkeysKey }) });
}

export const useTwoFactorSetup = () => useMutation({ mutationFn: api.auth.twoFactorSetup });
export const useNewRecoveryCodes = () => useMutation({ mutationFn: api.auth.newRecoveryCodes });

export function useTwoFactorEnable() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.auth.twoFactorEnable, onSuccess: () => qc.invalidateQueries({ queryKey: k.me }) });
}

export function useTwoFactorDisable() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.auth.twoFactorDisable, onSuccess: () => qc.invalidateQueries({ queryKey: k.me }) });
}
