// Wire types come from the backend's OpenAPI doc (src/schema.gen.ts, regenerate with `pnpm --filter @composa/api-client gen`).
// Only JSON documents the API types as free-form JsonNode are narrowed here, to the shapes in @composa/schemas.
import type { Snapshot, TokenDocument } from "@composa/schemas";
import type { components } from "./schema.gen.ts";
export type { Snapshot, TokenDocument };

type S = components["schemas"];

export type UserDto = S["UserDto"];
export type MeDto = S["MeDto"];
export type AdminUserRow = S["AdminUserRow"];
export type AdminUserPage = S["AdminUserPage"];
export type AdminUserDetail = S["AdminUserDetail"];
export type AdminActivity = S["AdminActivity"];
export type AdminLogEntry = S["AdminLogEntry"];
export type AdminActivityPage = S["AdminActivityPage"];
export type AdminLogPage = S["AdminLogPage"];
export type UserDesignSystem = S["UserDesignSystem"];
export type AuthProviders = S["AuthProviders"];
export type PresenceDto = S["PresenceDto"];
export type ImportPreview = S["ImportPreview"];
export type LoginResult = S["LoginResult"];
export type TwoFactorSetup = S["TwoFactorSetup"];
export type RecoveryCodes = S["RecoveryCodes"];
export type PasskeyDto = S["PasskeyDto"];
export type ListScope = "mine" | "shared" | "public" | "archived";
export type Visibility = S["Visibility"];
export type MyRole = Exclude<S["AccessLevel"], "none">; // the API never returns "none"
export type MemberRole = S["MemberRole"];
export type DesignSystemSummary = Omit<S["DesignSystemSummary"], "myRole"> & { myRole: MyRole };
export type MemberDto = S["MemberDto"];
export type ActivityDto = S["ActivityDto"];
export type ComponentDto = S["ComponentDto"];
export type ComponentInput = Required<S["ComponentInput"]>;
export type DocPageDto = S["DocPageDto"];
export type DocPageInput = Required<S["DocPageInput"]>;
export type AssetDto = S["AssetDto"];
export type ReleaseSummary = S["ReleaseSummary"];
export type ApiKeyDto = S["ApiKeyDto"];
export type ApiKeyScope = S["ApiKeyScope"];
export type ApiKeySecret = S["ApiKeySecret"];

export type TokensResponse = Omit<S["TokensDto"], "document"> & { document: TokenDocument };
export type StylesResponse = S["StylesDto"];
export type ReleaseDetail = { release: ReleaseSummary; snapshot: Snapshot };

export interface ProblemDetails { type?: string | null; title?: string | null; status?: number | null; detail?: string | null; errors?: Record<string, string[]>; [k: string]: unknown }
