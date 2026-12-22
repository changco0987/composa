import { api, ApiError } from "@composa/api-client";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { k } from "./keys.ts";

// Queries needed by several features live here so features never import each other.
/** The signed-in user, or null when signed out. */
export function useMe() {
  return useQuery({
    queryKey: k.me,
    queryFn: async () => { try { return await api.auth.me(); } catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e; } },
    staleTime: 60_000,
  });
}
/** Sign-in providers set up on this server (Google); fixed until the server restarts. */
export const useAuthProviders = () => useQuery({ queryKey: ["auth-providers"], queryFn: api.auth.providers, staleTime: Infinity });

export const useDesignSystem = (id: string) => useQuery({ queryKey: k.ds(id), queryFn: () => api.designSystems.get(id) });
/** True while the open design system (/ds/:id) is archived: everything in it is read-only until the owner restores it. */
export function useArchived() {
  const id = useParams().id ?? "";
  return !!useQuery({ queryKey: k.ds(id), queryFn: () => api.designSystems.get(id), enabled: !!id }).data?.archivedAt;
}
export const useDraftTokens = (id: string) => useQuery({ queryKey: [...k.draft(id), "tokens"], queryFn: () => api.draft.tokens(id) });
export const useDraftStyles = (id: string) => useQuery({ queryKey: [...k.draft(id), "styles"], queryFn: () => api.draft.styles(id) });
export const useReleases = (id: string) => useQuery({ queryKey: [...k.ds(id), "releases"], queryFn: () => api.releases.list(id) });
export const useRelease = (id: string, n: number) => useQuery({ queryKey: k.release(id, n), queryFn: () => api.releases.get(id, n), staleTime: Infinity });
