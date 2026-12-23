import { api } from "@composa/api-client";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { handleMutationError } from "../../../shared/errors.ts";

type Status = "all" | "active" | "suspended" | "admins";
const root = ["admin"] as const;

export const useAdminUsers = (q: { query: string; status: Status; page: number }, enabled = true) =>
  useQuery({ queryKey: [...root, "users", q], queryFn: () => api.admin.users(q), placeholderData: keepPreviousData, enabled });
export const useAdminUser = (id: string) => useQuery({ queryKey: [...root, "user", id], queryFn: () => api.admin.user(id) });

/** Pages of 50, newest first; the next page starts before the oldest item shown. */
export const useAdminActivity = (id: string) => useInfiniteQuery({
  queryKey: [...root, "activity", id],
  queryFn: ({ pageParam }) => api.admin.activity(id, pageParam),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (last) => (last.length === 50 ? last[last.length - 1].at : undefined),
});
export const useAdminLog = () => useInfiniteQuery({
  queryKey: [...root, "log"],
  queryFn: ({ pageParam }) => api.admin.log(pageParam),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (last) => (last.length === 50 ? last[last.length - 1].at : undefined),
});

/** Any backoffice action: afterwards everything admin-related is refetched. */
export function useAdminAction<V>(fn: (v: V) => Promise<void>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: root }), onError: (e) => handleMutationError(e) });
}
