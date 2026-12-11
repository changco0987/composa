# Composa

**A team workspace for building, reviewing and sharing design systems.**

Composa turns a design system — tokens, components, guidelines and brand assets — into something a team can work on together. Each person can start as many design-system ideas as they like. A design system stays a private **draft** while it's being shaped, and becomes a **published version** when it's ready to share: published versions never change, so everyone who opens "v3" sees exactly the same thing.

## What you can do

- **Own many design systems.** The home page lists *My design systems* and *Shared with me*.
- **Edit the draft** (owner and editors only):
  - **Tokens:** colours (with picker and WCAG contrast check), typography families and styles, spacing, radius and shadow; or the raw JSON in a code editor.
  - **Components:** HTML previews rendered with the design system's tokens and shared styles, plus a README per component.
  - **Docs:** Markdown guideline pages.
  - **Assets:** logos, icons and fonts.
- **Publish** an immutable version with release notes. Compare any two versions (or the draft), and restore an old version into the draft.
- **Share:** keep it private to people you add (Viewer or Editor), or let everyone signed in view the published versions.
- **Import and export** a zip in the claude.ai design-system artifact format. Export CSS variables and a Tailwind v4 `@theme` too.
- **Safe collaboration without live co-editing:** if two people save the same thing, the second save is refused with a "Reload" prompt instead of overwriting.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4 |
| UI | Radix UI primitives, Lucide icons, Monaco editor (bundled), react-markdown |
| Client data | TanStack Query, React Hook Form, Zod |
| Backend | ASP.NET Core minimal APIs on .NET 10, C# |
| Data | MySQL 8, Entity Framework Core 9, Pomelo provider |
| Auth | Local accounts, `PasswordHasher`, HttpOnly cookie |
| API docs | OpenAPI (built in), Swagger UI, TypeScript types generated with openapi-typescript |
| Tests | xUnit + NetArchTest (backend), Vitest + Testing Library (frontend), Playwright (end-to-end) |
| Tooling | pnpm workspaces |

Full rationale: [docs/design-system-application-tech-stack.md](docs/design-system-application-tech-stack.md).

## Architecture

| Decision | Choice |
|---|---|
| Frontend / backend | Separated, deployed independently |
| Repository | Monorepo |
| Backend | **Modular monolith**: one deployable API split into modules (Identity, DesignSystems, Tokens, Components, Docs, Assets, Releases). Each module owns its tables and exposes a small `Contracts` namespace; an architecture test fails the build if one module reaches into another's internals. |
| Frontend | **Feature-based modules**: `src/features/<feature>/{api,components,routes}`; features never import each other, shared code lives in `src/shared/` (enforced by a test). |
| Communication | REST + JSON, errors as RFC 7807 Problem Details |
| API contract | OpenAPI document generated at build time → TypeScript client types |
| Concurrency | Optimistic: every editable resource has a `version`; a stale save returns HTTP 409 |
| Releases | Immutable JSON snapshots, captured from every module through one `ISnapshotContributor` interface (also used by restore and import) |
| Security | Component previews run in an empty-`sandbox` iframe with a strict CSP; Markdown never renders raw HTML; access checked on every design-system route (404 if you can't see it, 403 if you can't change it); cross-site state changes rejected |
| Microservices / real-time | Not initially |

```
apps/
  api/                 ASP.NET Core API (src/Composa.Api, tests/Composa.Api.Tests, openapi/)
  web/                 React app (src/app, src/features, src/shared, e2e/)
packages/
  schemas/             Token document schema, CSS/Tailwind export, contrast, snapshot diff
  api-client/          Typed fetch client + types generated from the API's OpenAPI document
docs/
  architecture/        Decisions, module map, data formats and the full REST contract
```

Details: [docs/architecture/README.md](docs/architecture/README.md).

## Getting started

### Prerequisites

- .NET 10 SDK (`dotnet --list-sdks` shows `10.x`)
- Node 22 and pnpm (`corepack enable pnpm`)
- MySQL 8

### 1. Database (once)

```sh
sudo mysql <<'SQL'
CREATE USER IF NOT EXISTS 'composa'@'localhost' IDENTIFIED BY 'composa_dev_pw';
GRANT ALL ON `composa\_%`.* TO 'composa'@'localhost';
CREATE DATABASE IF NOT EXISTS composa_dev;
SQL
```

This local development account is what `apps/api/src/Composa.Api/appsettings.Development.json` uses. Use your own secrets for any shared environment (`ConnectionStrings__Default`).

### 2. Install and migrate

```sh
pnpm install
cd apps/api
dotnet tool restore
dotnet tool run dotnet-ef database update --project src/Composa.Api
cd ../..
```

### 3. Run

```sh
dotnet run --project apps/api/src/Composa.Api   # API  → http://localhost:5180  (Swagger: /swagger)
pnpm dev                                        # Web  → http://localhost:5175
```

Register an account, then create a design system or **Import** a zip.

### Tests

```sh
dotnet test apps/api      # backend; DB tests create and drop composa_test_* databases
                          # (override the server with COMPOSA_TEST_MYSQL)
pnpm test                 # frontend unit tests
pnpm e2e                  # end-to-end; needs the API running
                          # first time: pnpm --filter web exec playwright install chromium
```

### After changing the API

Building the API rewrites `apps/api/openapi/Composa.Api.json`. Regenerate the client types and type-check:

```sh
pnpm --filter @composa/api-client gen && pnpm typecheck
```

## Branches

| Branch | Purpose |
|---|---|
| `main` | Stable, released code |
| `development` | Integration branch; feature branches merge here |
| `sandbox` | Free-form experiments and demos, branched from `development` |
| `feature/*` | One feature each, merged into `development` |

## Before deploying

- Add a Content-Security-Policy header for the web app.
- Configure forwarded headers so the login rate limit sees real client IPs behind a proxy.
- Persist ASP.NET data-protection keys, so sign-in cookies survive restarts and work across instances.
- If the web app and API are on different sites, set `Cors:Origins` and switch the cookie to `SameSite=None; Secure`.
