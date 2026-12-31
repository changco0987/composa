import { api } from "@composa/api-client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { handleMutationError } from "../../../shared/errors.ts";

type Status = "all" | "active" | "suspended" | "admins";
const root = ["admin"] as const;

type Paging = { page: number; pageSize: number };

export const useAdminUsers = (q: { query: string; status: Status } & Paging, enabled = true) =>
  useQuery({ queryKey: [...root, "users", q], queryFn: () => api.admin.users(q), placeholderData: keepPreviousData, enabled });
export const useAdminUser = (id: string) => useQuery({ queryKey: [...root, "user", id], queryFn: () => api.admin.user(id) });

/** Newest first; keeps the current page on screen while the next one loads. */
export const useAdminActivity = (id: string, q: Paging) =>
  useQuery({ queryKey: [...root, "activity", id, q], queryFn: () => api.admin.activity(id, q), placeholderData: keepPreviousData });
export const useAdminLog = (q: Paging) =>
  useQuery({ queryKey: [...root, "log", q], queryFn: () => api.admin.log(q), placeholderData: keepPreviousData });

/** Any backoffice action: afterwards everything admin-related is refetched. */
export function useAdminAction<V>(fn: (v: V) => Promise<void>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: root }), onError: (e) => handleMutationError(e) });
}
