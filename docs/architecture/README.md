# Composa — architecture and API contract (v1)

Source of truth for the first build. Backend and frontend both implement against this file; change it first if the contract changes.

## Decisions

| Decision | Choice |
|---|---|
| Frontend/backend | Separated (`apps/web`, `apps/api`), deployed independently |
| Repository | Monorepo, pnpm workspaces (`apps/web`, `packages/*`); .NET solution under `apps/api` |
| Backend | Modular monolith: ASP.NET Core (net10.0) minimal APIs, one project, one `AppDbContext`, modules under `Modules/<Name>/` |
| Frontend | Feature-based: `apps/web/src/features/<feature>/`, shared code in `src/shared/` |
| Communication | REST + JSON (camelCase), errors as RFC 7807 ProblemDetails |
| API docs | OpenAPI (built-in `Microsoft.AspNetCore.OpenApi`), Swagger UI in Development; TS types generated into `packages/api-client` |
| Database | MySQL 8, EF Core 9 + Pomelo 9.0.0 (latest stable Pomelo; no EF 10 build yet). Fixed `MySqlServerVersion(8.0.46)` (no AutoDetect) |
| Auth | Local accounts: own `Users` table, `PasswordHasher<User>` (Microsoft.Extensions.Identity.Core), cookie authentication (HttpOnly, SameSite=Lax, 14-day sliding). Not the Identity EF stores: their net10 build needs EF Core 10, Pomelo supports EF Core 9. API returns 401/403, never redirects |
| Microservices | Not initially |
| Real-time | Not initially; optimistic concurrency (`version` field, HTTP 409) instead |

Deferred: visual builder (dnd kit), Storybook, Chromatic, Changesets, Turborepo, SignalR, Docker, GitHub Actions, Style Dictionary (two outputs come from one function in `packages/schemas`; add it when platform outputs such as iOS/Android are needed), per-theme token values (the imported format has one `value` per token).

## Dev setup

- API: `http://localhost:5180`. Web (Vite): `http://localhost:5175`, proxies `/api` to the API, so the cookie is same-origin in dev.
- Dev DB: `composa_dev`, user `composa`@`localhost`. Tests create and drop `composa_test_<guid>` databases using env `COMPOSA_TEST_MYSQL` (server connection string without a database).
- Independent deployment: allowed CORS origins come from config `Cors:Origins` (empty in dev). Cross-site hosting needs SameSite=None + Secure cookies — decide when hosting is known.

## Backend modules

`apps/api/src/Composa.Api/`

| Module | Owns (tables) | Public contract (`Modules/<M>/Contracts/`) |
|---|---|---|
| `Identity` | `Users`, `AccountEvents` (sign-in and security history, admin log), backoffice endpoints (`/api/admin`) | `ICurrentUser` (Id, required on authorized endpoints), `IUserDirectory` (display names by id) |
| `DesignSystems` | `DesignSystems`, `DesignSystemMembers`, `AuditLogs` | `IDesignSystemAccess`, `IDraftActivity`, `ISnapshotContributor` |
| `Tokens` | `TokenSets` | implements `ISnapshotContributor` ("tokens") |
| `Components` | `Components`, `ComponentStyles` | implements `ISnapshotContributor` ("components", "styles") |
| `Docs` | `DocPages` | implements `ISnapshotContributor` ("docs") |
| `Assets` | `Assets`, `AssetBlobs` | implements `ISnapshotContributor` ("assets") |
| `Releases` | `ReleaseVersions` | — (uses all contributors; also import/export zip) |

Rules: a module touches only its own tables (`db.Set<T>()` of its own entities) and calls other modules only through their `Contracts` namespace. `Shared/` holds `AppDbContext` (applies `IEntityTypeConfiguration`s from the assembly, no DbSets), ProblemDetails helpers and the endpoint-filter for access. An architecture test (NetArchTest) enforces this.

`IDesignSystemAccess.GetLevelAsync(dsId, userId) -> AccessLevel`: `None < Reader < Viewer < Editor < Owner`.
- Owner: `DesignSystems.OwnerId`. Editor/Viewer: `DesignSystemMembers.Role`.
- Reader: anyone signed in, when `Visibility = AllUsers` and at least one release exists.
- Draft read/write needs Editor. Releases read needs Reader. Members/visibility/delete need Owner.
- `None` → 404 (do not reveal existence). Visible but not allowed → 403.

`IDraftActivity.RecordAsync(dsId, action, summary)`: adds an `AuditLogs` row and sets `DesignSystems.DraftChangedAt = now`, in the caller's `SaveChanges` (same transaction).

`ISnapshotContributor { string Key; Task<JsonNode> CaptureAsync(dsId); Task RestoreAsync(dsId, JsonNode part) }`. Publish = capture all → `ReleaseVersions` row. Restore and Import = build a snapshot → `RestoreAsync` on every contributor. One code path.

Concurrency: each editable resource (DesignSystem, TokenSet, Component, ComponentStyles, DocPage) has an `int Version` concurrency token, incremented on every write. A write sends the `version` it was based on; a mismatch → 409 ProblemDetails `title: "Edit conflict"`.

Releases are immutable: no update/delete endpoint; only deleting the whole design system removes them. Asset bytes live in `AssetBlobs(DesignSystemId, Sha256)` and are never deleted while the design system exists, so release snapshots keep working after a draft asset is removed.

## Data formats

**TokenDocument** — the artifact's `tokens.json` shape. Unknown keys are preserved (passthrough).
```jsonc
{
  "name": "Workify", "version": 1,
  "color":   { "themes": [{ "id": "light", "name": "Light" }], "tokens": [{ "name": "color-primary", "value": "#7b1113", "usage": "…" }] },
  "type":    { "fonts": [], "families": { "display": "…", "text": "…" },
               "groups": [{ "name": "Display", "family": "display",
                            "styles": [{ "name": "display-lg", "fontSize": "40px", "lineHeight": 1.1, "letterSpacing": "0", "fontWeight": 600, "usage": "…" }] }] },
  "spacing": { "note": "…", "tokens": [{ "name": "space-1", "value": "4px", "usage": "…" }] },
  "radius":  { "tokens": [ … ] },
  "shadow":  { "tokens": [ … ] },
  "meta":    { … }   // optional, free-form
}
```
Validation (server authoritative, Zod mirror in `packages/schemas`): JSON object ≤ 512 KB; every token `name` matches `^[a-z0-9][a-z0-9-]{0,99}$` and is unique across color/spacing/radius/shadow/type styles; `value` string ≤ 500 chars; `usage` optional string ≤ 2000. `color`, `type`, `spacing`, `radius`, `shadow` optional; when present they have the shapes above.

New design system default: `{ "name": <name>, "version": 1, "color": { "themes": [{"id":"light","name":"Light"}], "tokens": [] }, "type": { "fonts": [], "families": {}, "groups": [] }, "spacing": { "tokens": [] }, "radius": { "tokens": [] }, "shadow": { "tokens": [] } }`.

**CSS variables** (`packages/schemas` `tokensToCss(doc, selector = ":root")`): `--<name>: <value>;` for color/spacing/radius/shadow tokens; `--font-<family>` for each `type.families` entry; per type style `--text-<name>`, `--text-<name>--line-height`, `--text-<name>--letter-spacing`, `--text-<name>--font-weight`. Tailwind v4 export: `@import "tailwindcss";\n@theme {\n<same declarations>\n}`.

**Snapshot** (release content, also draft snapshot):
```jsonc
{ "format": 1, "name": "…", "description": "…",
  "tokens": TokenDocument, "styles": "<bundle.css text>",
  "components": [{ "name", "group", "subtitle", "height", "readme", "previewHtml" }],
  "docs": [{ "slug", "title", "markdown", "order" }],
  "assets": [{ "group", "fileName", "contentType", "size", "sha256" }] }
```

**Zip format** (import and export; matches the claude.ai design-system artifact; a leading `project/` folder is optional on import):
- `tokens.json` → tokens. `design-system.json` → `title` used as name (optional).
- `components/bundle.css` → styles.
- `components/<Name>/preview.html` (+ optional `README.md`) → component. First line may be `<!-- @dsCard group="Actions" height=96 subtitle="…" -->`: parsed into group/height/subtitle and stripped from `previewHtml`. Defaults: group "Components", height 160. Export writes the header back.
- `README.md` → doc slug `readme`, order 0. Other top-level `*.md` → slug = file name without extension, title = first `# ` heading or file name. `components/*/README.md` are component readmes, not docs.
- `assets/<Group>/<file>` → asset. `assets/*/README.md` ignored.
- Limits: zip ≤ 20 MB, ≤ 1000 entries, total uncompressed ≤ 30 MB and per-file caps (tokens.json 512 KB, preview.html 512 KB, bundle.css 1 MB, Markdown 512 KB, assets 2 MB), counting real bytes while reading, never trusting headers; at most 2 imports or exports run at once server-wide (`RateLimit:HeavyConcurrent`); reject absolute paths, `..`, backslashes; component name `^[A-Za-z0-9 _-]{1,100}$`; at most 300 components, 300 Markdown pages and 500 assets; unknown files ignored.
- Quotas (`Shared/Quotas.cs`): a user owns at most 50 design systems; each has at most 300 components, 300 doc pages, and 500 assets totalling 200 MB. Browser writes (non-GET without an API key) are limited to `RateLimit:WritePerMinute` (300) per IP; people search to `RateLimit:SearchPerMinute` (60).

**Assets**: allowed content types `image/svg+xml, image/png, image/jpeg, image/webp, image/gif, font/woff2`; ≤ 2 MB each. Served with `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, and `Content-Disposition: inline; filename=…` for images, `attachment` otherwise.

## REST API

All under `/api`. All endpoints except register/login require the auth cookie (401 otherwise). JSON bodies only (`application/json`), except uploads (`multipart/form-data`). `{id}` = design system id (Guid).

### Auth
| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/auth/register` | `{ email, displayName, password }` | 200 `UserDto`, signs in. 400 validation; 409 email taken |
| POST | `/auth/login` | `{ email, password }` | 200 `UserDto`; 401 |
| POST | `/auth/logout` | — | 204 |
| GET | `/auth/me` | — | 200 `UserDto`; 401 |
| GET | `/users?query=` | — | 200 `UserDto[]` (query ≥ 2 chars, matches email or displayName, max 10, excludes caller) |

`UserDto { id, email, displayName }`. Password: 8–128 chars. Email unique, stored lower-cased and trimmed. Lockout after 5 failed logins for 5 minutes (`FailedLoginCount`, `LockoutEnd` on `Users`); login returns the same 401 for unknown email, wrong password and locked out.

### Design systems
| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| GET | `/design-systems?scope=mine\|shared` | signed in | — | `DesignSystemSummary[]`. `mine` = owner or editor; `shared` = viewer membership, or Reader via AllUsers, excluding `mine` |
| POST | `/design-systems` | signed in | `{ name, description? }` | 201 `DesignSystemSummary` |
| POST | `/design-systems/import` | signed in | multipart `file` (zip) | 201 `DesignSystemSummary`; 400 with reason |
| GET | `/design-systems/{id}` | Reader | — | `DesignSystemSummary` |
| PATCH | `/design-systems/{id}` | Editor | `{ name, description, version }` | `DesignSystemSummary`; 409 |
| PUT | `/design-systems/{id}/visibility` | Owner | `{ visibility }` | `DesignSystemSummary` |
| DELETE | `/design-systems/{id}` | Owner | — | 204 |
| GET | `/design-systems/{id}/members` | Editor | — | `MemberDto[]` |
| PUT | `/design-systems/{id}/members/{userId}` | Owner | `{ role }` | `MemberDto` (adds or changes). 400 if userId is the owner |
| DELETE | `/design-systems/{id}/members/{userId}` | Owner | — | 204 |
| GET | `/design-systems/{id}/activity` | Editor | — | `ActivityDto[]`, newest 50 |

`DesignSystemSummary { id, name, description, ownerId, ownerName, visibility: "private"|"allUsers", myRole: "owner"|"editor"|"viewer"|"reader", latestRelease: number|null, latestReleaseAt: string|null, hasUnpublishedChanges: boolean, updatedAt, version }`
- `hasUnpublishedChanges` = no release yet, or `DraftChangedAt > latest PublishedAt`.
- Name: 1–100 chars, description ≤ 500.

`MemberDto { userId, email, displayName, role: "editor"|"viewer" }`. `ActivityDto { at, userName, action, summary }`.

### Draft (Editor)
| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/design-systems/{id}/draft/tokens` | — | `{ document: TokenDocument, version }` |
| PUT | `/design-systems/{id}/draft/tokens` | `{ document, version }` | same; 400 validation; 409 |
| GET | `/design-systems/{id}/draft/styles` | — | `{ css, version }` |
| PUT | `/design-systems/{id}/draft/styles` | `{ css, version }` | same (css ≤ 512 KB); 409 |
| GET | `/design-systems/{id}/draft/components` | — | `ComponentDto[]` ordered by group, name |
| POST | `/design-systems/{id}/draft/components` | `ComponentInput` | 201 `ComponentDto`; 409 if name taken |
| PUT | `/design-systems/{id}/draft/components/{componentId}` | `ComponentInput & { version }` | `ComponentDto`; 409 |
| DELETE | `/design-systems/{id}/draft/components/{componentId}` | — | 204 |
| GET | `/design-systems/{id}/draft/docs` | — | `DocPageDto[]` ordered by order, title |
| POST | `/design-systems/{id}/draft/docs` | `DocPageInput` | 201 `DocPageDto`; 409 if slug taken |
| PUT | `/design-systems/{id}/draft/docs/{pageId}` | `DocPageInput & { version }` | `DocPageDto`; 409 |
| DELETE | `/design-systems/{id}/draft/docs/{pageId}` | — | 204 |
| GET | `/design-systems/{id}/draft/assets` | — | `AssetDto[]` |
| POST | `/design-systems/{id}/draft/assets` | multipart `file`, `group` | 201 `AssetDto`; 400 type/size; 409 if group+fileName taken |
| DELETE | `/design-systems/{id}/draft/assets/{assetId}` | — | 204 |
| GET | `/design-systems/{id}/draft/assets/{assetId}/content` | — | bytes |
| GET | `/design-systems/{id}/draft/snapshot` | — | `Snapshot` |
| GET | `/design-systems/{id}/draft/export.zip` | — | zip |

`ComponentInput { name, group, subtitle?, height, readme, previewHtml }` — name per zip rule, group 1–100, subtitle ≤ 200, height 40–2000, readme ≤ 100 KB, previewHtml ≤ 200 KB.
`ComponentDto = ComponentInput & { id, version, updatedAt }`.
`DocPageInput { slug, title, markdown, order }` — slug `^[a-z0-9][a-z0-9-]{0,99}$`, title 1–200, markdown ≤ 200 KB.
`DocPageDto = DocPageInput & { id, version, updatedAt }`.
`AssetDto { id, group, fileName, contentType, size, sha256 }`.

### Releases
| Method | Path | Access | Body | Response |
|---|---|---|---|---|
| GET | `/design-systems/{id}/releases` | Reader | — | `ReleaseSummary[]` newest first (never loads snapshots) |
| POST | `/design-systems/{id}/releases` | Editor | `{ notes }` (1–5000) | 201 `ReleaseSummary` |
| GET | `/design-systems/{id}/releases/{number}` | Reader | — | `{ release: ReleaseSummary, snapshot: Snapshot }` |
| GET | `/design-systems/{id}/releases/{number}/assets/{sha256}` | Reader | — | bytes (only if sha256 is in that snapshot) |
| GET | `/design-systems/{id}/releases/{number}/export.zip` | Reader | — | zip |
| POST | `/design-systems/{id}/releases/{number}/restore` | Editor | — | 204; draft replaced by the snapshot, audit row written |

`ReleaseSummary { number, notes, publishedById, publishedByName, publishedAt }`. Numbers start at 1, unique per design system (unique index; a concurrent publish that loses the race retries once, then 409).

## Frontend

`apps/web/src/`
- `features/auth` — login, register, `useMe`, route guard.
- `features/design-systems` — home lists (My design systems / Shared with me), create dialog, import dialog, settings (rename, delete).
- `features/tokens` — token editor (color table with swatch, picker and contrast ratio vs `color-canvas` or #fff with AA badge; type families and styles with live sample; spacing, radius, shadow tables; raw JSON tab in Monaco validated by Zod), CSS / Tailwind export.
- `features/components` — catalog grouped by `group`, sandboxed preview, component detail (README rendered + preview), editors (Monaco html/markdown), shared styles editor (Monaco css).
- `features/docs` — page list, Markdown view (react-markdown + remark-gfm, raw HTML not rendered), Monaco editor.
- `features/assets` — grid, upload, delete.
- `features/releases` — release list, publish dialog, release viewer, compare (any two of draft/releases: added/removed/changed tokens, components, docs), restore.
- `features/sharing` — visibility (Private: only people added / All signed-in users can view published versions), members with role select, add-person search.
- `shared/` — app shell, API client, query client, UI primitives (Radix), `PreviewFrame`.

Views take data as props, so the draft workspace (`/ds/:id/...`, editable) and the release viewer (`/ds/:id/v/:n/...`, read-only, from the snapshot) reuse the same components.

**PreviewFrame** (security boundary): `<iframe sandbox="" srcdoc=…>` — empty sandbox (no scripts, no same-origin). `srcdoc` = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">` + `<style>` tokensToCss + `</style><style>` styles `</style>` + previewHtml. Height from the component. Escape `</style` inside CSS strings before inlining.

Routes: `/login`, `/register`, `/` (home), `/ds/:id` (→ tokens), `/ds/:id/{tokens,components,components/:componentId,docs,docs/:pageId,assets,releases,compare,sharing,settings}`, `/ds/:id/v/:n/{tokens,components,components/:name,docs,docs/:slug}`. Readers/viewers opening `/ds/:id` go to the latest release (or "Nothing published yet").

On 409: toast "Someone else saved this first. Reload to see their changes." with a Reload action; keep the user's unsaved text in the editor.

## Implementation notes (after the first build)

- **Dev ports:** web 5175 (5173 is used by another local project), API 5180.
- **CSRF:** besides SameSite=Lax, the API rejects non-GET requests whose `Sec-Fetch-Site` is `same-site`/`cross-site` unless `Origin` is in `Cors:Origins`.
- **Numbers:** JSON number handling is strict and enums reject integers, so the OpenAPI types are exact. `packages/api-client/src/schema.gen.ts` is generated from `apps/api/openapi/Composa.Api.json` (written on every API build): `pnpm --filter @composa/api-client gen`.
- **Module contracts added:** `IReleaseInfo` (Releases → DesignSystems: reader access, latest release), `IDesignSystemCatalog` (DesignSystems → Releases: create on import, summaries), `IAssetBlobs` (Assets → Releases: blob bytes for import/export).
- **Design system PATCH** uses `UPDATE … WHERE Version = @v` (not an EF concurrency token), so draft edits bumping `DraftChangedAt` don't cause false 409s.
- **Publish** reads the snapshot in one REPEATABLE READ transaction. Restore and import save once (one transaction).
- **Failed-login counter** is incremented atomically. Lockout is reliable under parallel attempts.
- **Untrusted values in the app's own DOM:** colour swatches render only values that `CSS.supports("color")` accepts. Markdown renders images only from `/api/` or `data:image/` URLs.
- **Monaco** is bundled locally (no CDN).
- **Export round trip:** `"` in a component group/subtitle becomes `'`, and runs of `-` collapse to one (the `@dsCard` header has no escapes). Doc titles are re-derived from the first `# ` heading.
- **Containers:** `apps/api/Dockerfile` (ASP.NET runtime, non-root, port 8080, keys in `/keys`) and `apps/web/Dockerfile` (nginx serving the build and proxying `/api`, so the cookie stays same-origin). `nginx.conf` is the single source of the security headers; `vite preview` serves the same ones for the e2e run.
- **API runtime switches:** `Database:MigrateOnStartup`, `DataProtection:KeysPath`, `ForwardedHeaders:Enabled`; `GET /api/health` (anonymous, checks the database).
- **OpenAPI paths are sorted** by a document transformer so the committed file is byte-stable for the CI drift check.
