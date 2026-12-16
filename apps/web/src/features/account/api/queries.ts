import { api, type ApiKeyScope } from "@composa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { handleMutationError } from "../../../shared/errors.ts";

const key = ["api-keys"];
export const useApiKeys = () => useQuery({ queryKey: key, queryFn: api.apiKeys.list });

function useKeyMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: key }), onError: (e) => handleMutationError(e) });
}
export const useCreateApiKey = () => useKeyMutation((b: { name: string; scope: ApiKeyScope; expiresInDays: number }) => api.apiKeys.create(b));
export const useRotateApiKey = () => useKeyMutation((b: { id: string; graceHours: number }) => api.apiKeys.rotate(b.id, b.graceHours));
export const useRevokeApiKey = () => useKeyMutation((id: string) => api.apiKeys.revoke(id));
