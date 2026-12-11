import { api } from "@composa/api-client";
import { useQuery } from "@tanstack/react-query";
import { k } from "./keys.ts";

// Queries needed by several features live here so features never import each other.
export const useDesignSystem = (id: string) => useQuery({ queryKey: k.ds(id), queryFn: () => api.designSystems.get(id) });
export const useDraftTokens = (id: string) => useQuery({ queryKey: [...k.draft(id), "tokens"], queryFn: () => api.draft.tokens(id) });
export const useDraftStyles = (id: string) => useQuery({ queryKey: [...k.draft(id), "styles"], queryFn: () => api.draft.styles(id) });
export const useReleases = (id: string) => useQuery({ queryKey: [...k.ds(id), "releases"], queryFn: () => api.releases.list(id) });
export const useRelease = (id: string, n: number) => useQuery({ queryKey: k.release(id, n), queryFn: () => api.releases.get(id, n), staleTime: Infinity });
