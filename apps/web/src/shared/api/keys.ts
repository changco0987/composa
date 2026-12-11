export const k = {
  me: ["me"] as const,
  list: (scope: string) => ["design-systems", scope] as const,
  ds: (id: string) => ["ds", id] as const,
  draft: (id: string) => ["ds", id, "draft"] as const,
  release: (id: string, n: number) => ["ds", id, "release", n] as const,
};
