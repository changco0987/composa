import type * as T from "./types.ts";

export class ApiError extends Error {
  constructor(public status: number, public problem: T.ProblemDetails | null) {
    // A 401 with no body is the session having ended (a wrong password comes with a problem title).
    super(problem?.detail || problem?.title || (status === 401 ? "You've been signed out. Sign in again in a new tab, then retry." : `HTTP ${status}`));
  }
  get isConflict() { return this.status === 409; }
}

async function request<R>(method: string, path: string, body?: unknown, form?: FormData): Promise<R> {
  const init: RequestInit = { method, credentials: "include", headers: { Accept: "application/json" } };
  if (form) init.body = form;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  const res = await fetch(`/api${path}`, init);
  if (!res.ok) {
    let problem: T.ProblemDetails | null = null;
    try { problem = await res.json(); } catch { /* not JSON */ }
    throw new ApiError(res.status, problem);
  }
  if (res.status === 204) return undefined as R;
  return (await res.json()) as R;
}

const get = <R>(p: string) => request<R>("GET", p);
const send = <R>(m: string, p: string, b?: unknown) => request<R>(m, p, b);
const ds = (id: string) => `/design-systems/${id}`;
/** Query string from the set values (empty strings and null/undefined left out). */
const qs = (q: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(q).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]));

export const api = {
  auth: {
    register: (b: { email: string; displayName: string; password: string }) => send<T.MeDto>("POST", "/auth/register", b),
    /** With two-factor on, `me` is null and `twoFactorRequired` true: finish with loginTwoFactor. */
    login: (b: { email: string; password: string }) => send<T.LoginResult>("POST", "/auth/login", b),
    /** An authenticator-app code or a recovery code, after login answered twoFactorRequired. */
    loginTwoFactor: (code: string) => send<T.MeDto>("POST", "/auth/login/two-factor", { code }),
    twoFactorSetup: (password: string) => send<T.TwoFactorSetup>("POST", "/auth/me/two-factor/setup", { password }),
    twoFactorEnable: (code: string) => send<T.RecoveryCodes>("POST", "/auth/me/two-factor/enable", { code }),
    twoFactorDisable: (b: { password: string; code: string }) => send<void>("POST", "/auth/me/two-factor/disable", b),
    newRecoveryCodes: (code: string) => send<T.RecoveryCodes>("POST", "/auth/me/two-factor/recovery-codes", { code }),
    passkeys: () => get<T.PasskeyDto[]>("/auth/me/passkeys"),
    /** WebAuthn creation options (JSON form) for adding a passkey; needs the password again. */
    passkeyOptions: (password: string) => send<Record<string, unknown>>("POST", "/auth/me/passkeys/options", { password }),
    addPasskey: (b: { name: string; credential: unknown }) => send<T.PasskeyDto>("POST", "/auth/me/passkeys", b),
    deletePasskey: (id: string) => send<void>("DELETE", `/auth/me/passkeys/${id}`),
    passkeySignInOptions: () => send<Record<string, unknown>>("POST", "/auth/passkeys/sign-in/options"),
    passkeySignIn: (credential: unknown) => send<T.MeDto>("POST", "/auth/passkeys/sign-in", { credential }),
    logout: () => send<void>("POST", "/auth/logout"),
    /** Which sign-in providers this server has set up. */
    providers: () => get<T.AuthProviders>("/auth/providers"),
    /** Full-page address for Google: the server redirects to Google and back, then to `returnTo` (a path on this site). */
    googleUrl: (intent: "signin" | "connect" | "reauth", returnTo = "/") => `/api/auth/google?intent=${intent}&returnTo=${encodeURIComponent(returnTo)}`,
    /** Checks the password, then googleUrl("connect") may start within 5 minutes. */
    googleConnect: (password: string) => send<void>("POST", "/auth/me/google/connect", { password }),
    googleDisconnect: () => send<void>("DELETE", "/auth/me/google"),
    me: () => get<T.MeDto>("/auth/me"),
    updateProfile: (b: { displayName?: string; showPresence?: boolean }) => send<T.MeDto>("PATCH", "/auth/me", b),
    changeEmail: (b: { email: string; currentPassword: string }) => send<T.MeDto>("PUT", "/auth/me/email", b),
    changePassword: (b: { currentPassword: string; newPassword: string }) => send<void>("PUT", "/auth/me/password", b),
    signOutOthers: () => send<void>("POST", "/auth/me/sign-out-others"),
    deleteAccount: (currentPassword: string) => send<void>("POST", "/auth/me/delete", { currentPassword }),
    uploadAvatar: (image: Blob) => { const f = new FormData(); f.append("file", image, "avatar"); return request<T.MeDto>("PUT", "/auth/me/avatar", undefined, f); },
    deleteAvatar: () => send<T.MeDto>("DELETE", "/auth/me/avatar"),
    /** Null when the user has no picture. The version makes the URL change (and the cache refresh) on every upload. */
    avatarUrl: (userId: string, version: number | null | undefined) => (version ? `/api/users/${userId}/avatar?v=${version}` : null),
    searchUsers: (query: string) => get<T.UserDto[]>(`/users?query=${encodeURIComponent(query)}`),
  },
  /** The backoffice: admins only (with two-factor or a passkey). Every action needs a reason, kept in the admin log. */
  admin: {
    /** Lists come in numbered pages: `page` from 1, `pageSize` 1-100 (default 20). */
    users: (q: { query?: string; status?: "all" | "active" | "suspended" | "admins"; page?: number; pageSize?: number }) => get<T.AdminUserPage>(`/admin/users?${qs(q)}`),
    user: (id: string) => get<T.AdminUserDetail>(`/admin/users/${id}`),
    activity: (id: string, q: { page?: number; pageSize?: number }) => get<T.AdminActivityPage>(`/admin/users/${id}/activity?${qs(q)}`),
    log: (q: { page?: number; pageSize?: number }) => get<T.AdminLogPage>(`/admin/log?${qs(q)}`),
    act: (id: string, action: "suspend" | "reactivate" | "sign-out" | "revoke-keys" | "reset-security" | "delete", reason: string) =>
      send<void>("POST", `/admin/users/${id}/${action}`, { reason }),
    setAdmin: (id: string, isAdmin: boolean, reason: string) => send<void>("PUT", `/admin/users/${id}/admin`, { isAdmin, reason }),
    handOver: (dsId: string, b: { fromUserId: string; toUserId: string; reason: string }) => send<void>("POST", `/admin/design-systems/${dsId}/hand-over`, b),
  },
  apiKeys: {
    list: () => get<T.ApiKeyDto[]>("/auth/api-keys"),
    // currentPassword: Google-only accounts leave it out and confirm with Google first (googleUrl("reauth", …)).
    create: (b: { name: string; scope: T.ApiKeyScope; expiresInDays: number; currentPassword?: string }) => send<T.ApiKeySecret>("POST", "/auth/api-keys", b),
    rotate: (keyId: string, graceHours: number, currentPassword?: string) => send<T.ApiKeySecret>("POST", `/auth/api-keys/${keyId}/rotate`, { graceHours, currentPassword }),
    revoke: (keyId: string) => send<void>("DELETE", `/auth/api-keys/${keyId}`),
  },
  designSystems: {
    list: (scope: T.ListScope) => get<T.DesignSystemSummary[]>(`/design-systems?scope=${scope}`),
    create: (b: { name: string; description?: string }) => send<T.DesignSystemSummary>("POST", "/design-systems", b),
    /** Saves the caller's own custom order for one home-page list (ids in display order). */
    saveOrder: (ids: string[]) => send<void>("PUT", "/design-systems/order", { ids }),
    import: (file: File, name?: string) => {
      const f = new FormData(); f.append("file", file); if (name) f.append("name", name);
      return request<T.DesignSystemSummary>("POST", "/design-systems/import", undefined, f);
    },
    /** What a zip would import, without creating anything. */
    importPreview: (file: File) => { const f = new FormData(); f.append("file", file); return request<T.ImportPreview>("POST", "/design-systems/import/preview", undefined, f); },
    /** Replaces this design system's whole draft with the zip's content; 409 if the draft changed after `draftChangedAt` (its updatedAt when previewed). */
    importIntoDraft: (id: string, file: File, draftChangedAt?: string) => {
      const f = new FormData(); f.append("file", file); if (draftChangedAt) f.append("draftChangedAt", draftChangedAt);
      return request<void>("POST", `${ds(id)}/draft/import`, undefined, f);
    },
    /** A new design system owned by you, from the draft (editors) or a release. */
    copy: (id: string, b: { name?: string; release?: number }) => send<T.DesignSystemSummary>("POST", `${ds(id)}/copy`, b),
    get: (id: string) => get<T.DesignSystemSummary>(ds(id)),
    update: (id: string, b: { name: string; description: string; version: number }) => send<T.DesignSystemSummary>("PATCH", ds(id), b),
    setVisibility: (id: string, visibility: T.Visibility) => send<T.DesignSystemSummary>("PUT", `${ds(id)}/visibility`, { visibility }),
    setArchived: (id: string, archived: boolean) => send<T.DesignSystemSummary>("PUT", `${ds(id)}/archived`, { archived }),
    remove: (id: string) => send<void>("DELETE", ds(id)),
    members: (id: string) => get<T.MemberDto[]>(`${ds(id)}/members`),
    setMember: (id: string, userId: string, role: T.MemberRole) => send<T.MemberDto>("PUT", `${ds(id)}/members/${userId}`, { role }),
    removeMember: (id: string, userId: string) => send<void>("DELETE", `${ds(id)}/members/${userId}`),
    heartbeat: (id: string, section: string | null) => send<T.PresenceDto[]>("POST", `${ds(id)}/presence`, { section }),
    /** Fire-and-forget on page exit; keepalive lets it finish after the page is gone. */
    leave: (id: string) => { void fetch(`/api${ds(id)}/presence`, { method: "DELETE", credentials: "include", keepalive: true }).catch(() => {}); },
    transferOwnership: (id: string, userId: string) => send<T.DesignSystemSummary>("PUT", `${ds(id)}/owner`, { userId }),
    activity: (id: string) => get<T.ActivityDto[]>(`${ds(id)}/activity`),
  },
  draft: {
    tokens: (id: string) => get<T.TokensResponse>(`${ds(id)}/draft/tokens`),
    saveTokens: (id: string, b: T.TokensResponse) => send<T.TokensResponse>("PUT", `${ds(id)}/draft/tokens`, b),
    styles: (id: string) => get<T.StylesResponse>(`${ds(id)}/draft/styles`),
    saveStyles: (id: string, b: T.StylesResponse) => send<T.StylesResponse>("PUT", `${ds(id)}/draft/styles`, b),
    components: (id: string) => get<T.ComponentDto[]>(`${ds(id)}/draft/components`),
    createComponent: (id: string, b: T.ComponentInput) => send<T.ComponentDto>("POST", `${ds(id)}/draft/components`, b),
    updateComponent: (id: string, cid: string, b: T.ComponentInput & { version: number }) => send<T.ComponentDto>("PUT", `${ds(id)}/draft/components/${cid}`, b),
    deleteComponent: (id: string, cid: string) => send<void>("DELETE", `${ds(id)}/draft/components/${cid}`),
    docs: (id: string) => get<T.DocPageDto[]>(`${ds(id)}/draft/docs`),
    createDoc: (id: string, b: T.DocPageInput) => send<T.DocPageDto>("POST", `${ds(id)}/draft/docs`, b),
    updateDoc: (id: string, pid: string, b: T.DocPageInput & { version: number }) => send<T.DocPageDto>("PUT", `${ds(id)}/draft/docs/${pid}`, b),
    deleteDoc: (id: string, pid: string) => send<void>("DELETE", `${ds(id)}/draft/docs/${pid}`),
    assets: (id: string) => get<T.AssetDto[]>(`${ds(id)}/draft/assets`),
    uploadAsset: (id: string, file: File, group: string) => {
      const f = new FormData(); f.append("file", file); f.append("group", group);
      return request<T.AssetDto>("POST", `${ds(id)}/draft/assets`, undefined, f);
    },
    deleteAsset: (id: string, aid: string) => send<void>("DELETE", `${ds(id)}/draft/assets/${aid}`),
    assetUrl: (id: string, aid: string) => `/api${ds(id)}/draft/assets/${aid}/content`,
    snapshot: (id: string) => get<T.Snapshot>(`${ds(id)}/draft/snapshot`),
    exportUrl: (id: string) => `/api${ds(id)}/draft/export.zip`,
  },
  releases: {
    list: (id: string) => get<T.ReleaseSummary[]>(`${ds(id)}/releases`),
    publish: (id: string, notes: string) => send<T.ReleaseSummary>("POST", `${ds(id)}/releases`, { notes }),
    get: (id: string, n: number) => get<T.ReleaseDetail>(`${ds(id)}/releases/${n}`),
    assetUrl: (id: string, n: number, sha256: string) => `/api${ds(id)}/releases/${n}/assets/${sha256}`,
    exportUrl: (id: string, n: number) => `/api${ds(id)}/releases/${n}/export.zip`,
    restore: (id: string, n: number) => send<void>("POST", `${ds(id)}/releases/${n}/restore`),
  },
};
