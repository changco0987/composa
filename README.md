# Composa

**A team workspace for building, reviewing and sharing design systems.**

**Try it:** [composa.laboratoryworks.app](https://composa.laboratoryworks.app/) — create an account to start your own design system.

![Composa home page: your design systems](docs/screenshots/home.png)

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
- **Connect AI assistants** (Claude Code, Cursor, VS Code…) through the built-in MCP server, with personal API keys. See [Connect an AI assistant (MCP)](#connect-an-ai-assistant-mcp).
- **Safe collaboration without live co-editing:** if two people save the same thing, the second save is refused with a "Reload" prompt instead of overwriting.

## Screenshots

| | |
|---|---|
| ![Colour tokens with usage notes and WCAG contrast](docs/screenshots/tokens.png) | ![Component catalog rendered with the design system's tokens](docs/screenshots/components.png) |
| **Tokens:** colours, type, spacing, radius and shadow, with contrast checks | **Components:** live previews styled by the tokens |
| ![Component specs measured from the preview and matched to tokens](docs/screenshots/component-specs.png) | ![Command palette: search and run commands with Ctrl+K](docs/screenshots/command-palette.png) |
| **Specs:** size, padding, radius and colours, matched to tokens | **Ctrl+K:** search everything or run a command |

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4 |
| UI | Radix UI primitives, Lucide icons, Monaco editor (bundled), react-markdown |
| Client data | TanStack Query, React Hook Form, Zod |
| Backend | ASP.NET Core minimal APIs on .NET 10, C# |
| Data | MySQL 8, Entity Framework Core 9, Pomelo provider |
| Auth | Local accounts, `PasswordHasher`, HttpOnly cookie; passkeys, two-factor and optional Google sign-in |
| API docs | OpenAPI (built in), Swagger UI, TypeScript types generated with openapi-typescript |
| Tests | xUnit + NetArchTest (backend), Vitest + Testing Library (frontend), Playwright (end-to-end) |
| Tooling | pnpm workspaces |
| Containers | Docker (API on ASP.NET runtime image, web on nginx), Docker Compose |
| CI/CD | GitHub Actions, images published to GitHub Container Registry (GHCR) |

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
pnpm lint                 # frontend lint (oxlint)
pnpm test                 # frontend unit tests
pnpm e2e                  # end-to-end; needs the API running
                          # first time: pnpm --filter web exec playwright install chromium
```

### After changing the API

Building the API rewrites `apps/api/openapi/Composa.Api.json`. Regenerate the client types and type-check:

```sh
pnpm --filter @composa/api-client gen && pnpm typecheck
```

## Connect an AI assistant (MCP)

Composa runs an [MCP](https://modelcontextprotocol.io) server at `/mcp` (Streamable HTTP). It has one tool per app action: list and read design systems, edit tokens, components, styles, docs and assets, publish and restore releases, manage members, import and export zips. Every tool goes through the same API, so roles, validation and edit conflicts work exactly as in the app.

1. In the app, open **API keys** (top right), name a key, choose the access (full or read-only) and the expiry, and create it.
2. Copy the key. It is shown once only.
3. Add the server to your client. The page shows both forms ready to copy:

```bash
claude mcp add --transport http composa https://<your-host>/mcp --header "Authorization: Bearer cmp_…"
```

```json
{ "mcpServers": { "composa": { "type": "http", "url": "https://<your-host>/mcp", "headers": { "Authorization": "Bearer cmp_…" } } } }
```

**How keys are protected**

- Keys are `cmp_` + 256 random bits (OS CSPRNG) + a checksum. The prefix lets secret scanners spot a leaked key; the checksum rejects typos without a database lookup.
- Only a SHA-256 hash and the last 4 characters are stored, so a database leak does not leak usable keys.
- Every key expires (7–365 days). **Rotate** issues a new key with the same name, access and lifetime; the old key keeps working for a grace period you choose (none, 1 hour, 24 hours or 7 days), so clients can be switched over without downtime. **Revoke** stops a key at once.
- Read-only keys can only read. Each key has exactly its owner's access to each design system.
- Keys can't create, list, rotate or revoke keys: that needs a browser sign-in, so a leaked key can't extend itself.
- `/mcp` accepts API keys only, never the browser cookie. Requests with a key are rate-limited per client IP (`RateLimit:ApiKeyPerMinute`, default 600), and the last use of each key is recorded.
- Always use HTTPS: the key travels in the `Authorization` header.

The MCP tools call the API on the same server. When the API listens on an address it can't reach itself through, set `Mcp__SelfBaseUrl` (for example `http://127.0.0.1:8080`).

## Run with Docker

Runs MySQL, the API and the web app (nginx serves the app and proxies `/api`, so everything is one origin). Migrations run on API start-up.

```sh
cp .env.example .env              # set MYSQL_PASSWORD and MYSQL_ROOT_PASSWORD
docker compose up -d --build      # → http://localhost:8080
```

To run the images CI published instead of building them:

```sh
echo <token with read:packages> | docker login ghcr.io -u <github-user> --password-stdin
COMPOSA_TAG=latest docker compose pull && docker compose up -d
```

| Volume | Holds |
|---|---|
| `db-data` | MySQL data |
| `dp-keys` | ASP.NET data-protection keys (sign-in cookies survive restarts). Keep it with the database backups. |

API settings for containers (environment variables): `ConnectionStrings__Default`, `Database__MigrateOnStartup`, `DataProtection__KeysPath` (set to `/keys` in the image), `ForwardedHeaders__Enabled` (only when the API is reachable solely through the proxy), `Cors__Origins__0`.

### Without Docker (Alpine, e.g. a Homedroid phone)

`deploy/homedroid/build.sh` installs .NET 10, MariaDB, nginx and Node with `apk`, then builds the API and the web app. `deploy/homedroid/start.sh` runs MariaDB and the API on localhost and nginx on `$PORT` (default 3000), with the same `nginx.conf` as the container. Set `MYSQL_PASSWORD` (letters and numbers only). Data is kept in `/var/lib/composa` (`COMPOSA_DATA`), outside the app folder, so redeploys keep it. Set `CLOUDFLARE_TUNNEL_TOKEN` to also run a Cloudflare Tunnel (public hostname → `http://localhost:$PORT`); it starts and restarts with the app.

**Backups.** `start.sh` also runs `deploy/homedroid/backup.sh`, which dumps the database a minute after start and then once a day into `/var/lib/composa/backups` (`composa-YYYY-MM-DD-HHMM.sql.gz`), keeping the newest 14 (`BACKUP_KEEP`). Uploaded assets live in the database, so a dump is the whole site. A backup on the phone does not survive losing the phone: set `BACKUP_REMOTE` to an rclone destination (for example `r2:composa-backups`, configured with `RCLONE_CONFIG_R2_*` environment variables, ideally through an rclone `crypt` remote so the copy is encrypted) to copy each dump off the device. Run `sh deploy/homedroid/backup.sh once` for a backup on demand. Restore with the app stopped:

```sh
gunzip -c /var/lib/composa/backups/composa-<date>.sql.gz | mariadb -h 127.0.0.1 -u composa -p composa
```

## CI/CD

[`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml) runs the checks below on pull requests into `development` and `sandbox`. The `sandbox` → `main` pull request and the push to `main` carry that same tested code, so they skip the checks; the push to `main` only publishes the images:

| Job | Checks |
|---|---|
| API | Release build, the committed OpenAPI document is current, xUnit tests against a MySQL service |
| Web | Generated API client types are current, type-check, Vitest, production build |
| End-to-end | Playwright against the production build served with the production security headers; fails on any CSP violation |
| Docker | `docker compose up --build`, then health, page, headers and a registration through nginx |
| Publish (`main` and `v*` tags) | Builds and pushes `ghcr.io/changco0987/composa-api` and `composa-web` |

Image tags: `main`, `sha-<commit>`, `latest` for `main`, and `1.2.3` for a `v1.2.3` tag. Deploying is pulling a tag with the compose file above on the target host.

## Branches

Every change reaches `main` through pull requests, one stage at a time:

```
feature/* ──PR──▶ development ──PR──▶ sandbox ──PR──▶ main
```

| Branch | Purpose | Receives PRs from |
|---|---|---|
| `feature/*`, `fix/*`, `chore/*`, `docs/*` | One change each, branched from `development` | — |
| `development` | Integration | work branches |
| `sandbox` | Pre-release testing and demos | `development` only |
| `main` | Released code; CI publishes `latest` images | `sandbox` only |

Nobody pushes to `development`, `sandbox` or `main` directly. The **PR flow** check ([`.github/workflows/pr-flow.yml`](.github/workflows/pr-flow.yml)) fails any pull request that skips a stage, and branch rules on all three branches require a pull request and the **PR flow** and **CI/CD** checks, for everyone. Collaborators' pull requests also need the maintainer's approval ([`CODEOWNERS`](.github/CODEOWNERS)). The maintainer may merge their own pull requests without a review (for example rule, CI/CD or housekeeping changes), but never with failing checks.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Every contribution is reviewed and approved by the maintainer before it merges. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## License

No license is granted. The code is published for reading and review; copying, modifying or redistributing it needs the author's written permission. Contributions are accepted under the terms in [CONTRIBUTING.md](CONTRIBUTING.md).

## Before deploying

The Docker setup already sends a Content-Security-Policy, forwards client IPs to the API and keeps data-protection keys in a volume. Still to decide per environment:

- Put TLS in front of port 8080 (a load balancer or reverse proxy). Have it set `X-Forwarded-Proto: https` and keep the API unpublished, so cookies are marked `Secure`.
- Use strong, unique database passwords in `.env` and back up both volumes.
- If the web app and API are hosted on different sites, set `Cors:Origins` and switch the cookie to `SameSite=None; Secure`.
