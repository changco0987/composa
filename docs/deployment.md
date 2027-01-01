# Deploying Composa

Three ways to run a release. Release-specific steps (migrations, new settings) are in [release-notes.md](release-notes.md); read the entry for the release first.

Every release reaches `main` through `feature/* → development → sandbox → main`, and only when CI passes. CI publishes the images `ghcr.io/changco0987/composa-api` and `composa-web` tagged `main` / `latest` and `sha-<commit>` when `main` changes.

All three ways share these rules:

- **The API updates the database itself** on start (`Database__MigrateOnStartup=true`). Back up first, because migrations can't be undone automatically.
- **Data-protection keys** sign the sign-in cookies and encrypt two-factor secrets. Keep them with the database: without them everyone is signed out, and two-factor users must sign in with a recovery code.
- **Health check:** `GET /api/health` returns `{"status":"ok"}` when the API can reach the database.

## 1. Local

### Development (hot reload)

Prerequisites: .NET 10 SDK, Node 22 with pnpm (`corepack enable pnpm`), MySQL 8. The first time, create the database as in the README ("Getting started").

```sh
git checkout development && git pull
pnpm install
(cd apps/api && dotnet tool restore && dotnet tool run dotnet-ef database update --project src/Composa.Api)
dotnet run --project apps/api/src/Composa.Api   # API → http://localhost:5180
pnpm dev                                        # web → http://localhost:5175
```

Check it before you push:

```sh
dotnet test apps/api && pnpm typecheck && pnpm test
pnpm --filter web build && (cd apps/web && E2E_PREVIEW=1 npx playwright test)   # needs the API running
```

### Production build on your machine (Docker)

```sh
cp .env.example .env                 # set MYSQL_PASSWORD and MYSQL_ROOT_PASSWORD
docker compose up -d --build         # → http://localhost:8080
curl -s localhost:8080/api/health
```

Passkeys work on `localhost`, but not on a LAN IP such as `http://192.168.x.x`: browsers allow passkeys only over HTTPS or on localhost.

## 2. Homedroid (Android phone)

Homedroid is one way to run Composa on an Android phone without Docker. Homedroid's Deployment module builds the app from Git with `deploy/homedroid/build.sh`, runs it with `deploy/homedroid/start.sh` (MariaDB, the API, nginx and the Cloudflare Tunnel), and redeploys when `main` changes.

### First setup (once)

In Homedroid → Deployment → From Git:

| Field | Value |
|---|---|
| Port | `3000` |
| Repository URL | `https://<read-only token>@github.com/changco0987/composa.git` |
| Branch | `main` |
| Runtime | Alpine |
| Build command | `sh deploy/homedroid/build.sh` |
| Start command | `sh deploy/homedroid/start.sh` |
| Redeploy when the branch changes | on |

Environment variables:

| Variable | Required | Purpose |
|---|---|---|
| `MYSQL_PASSWORD` | yes | Database password, letters and numbers only |
| `CLOUDFLARE_TUNNEL_TOKEN` | for public access | Runs the tunnel (public hostname → `http://127.0.0.1:3000`) |
| `BACKUP_REMOTE`, `RCLONE_CONFIG_*` | recommended | Copies the daily dump off the phone (use an rclone `crypt` remote) |
| `Google__ClientId`, `Google__ClientSecret` | no | Turns on "Continue with Google" (see [Google sign-in](#google-sign-in)) |
| `COMPOSA_DATA`, `PORT`, `BACKUP_KEEP` | no | Data folder (default `/var/lib/composa`), port (default 3000), number of dumps kept (default 14) |
| `LISTEN` | no | Address nginx listens on. Default `127.0.0.1`: only the tunnel on the phone reaches it, never the Wi-Fi network over plain http. Set `0.0.0.0` to also serve the LAN |

The repository token must be read-only: it's stored in Homedroid. Secrets go only in these variables, never in the repository.

In Cloudflare → your domain → SSL/TLS → Edge Certificates, turn on **Always Use HTTPS** (and HSTS once everything works). Composa also redirects plain-http visits that come through the tunnel to https and sends HSTS on https, but Cloudflare's setting catches them before they reach the phone.

### Each release

1. **Back up** in the Homedroid app shell: `sh deploy/homedroid/backup.sh once`. Dumps go to `/var/lib/composa/backups` and, if `BACKUP_REMOTE` is set, also off the phone.
2. **Merge to `main`** (sandbox → main pull request, all checks green). Homedroid notices within about 5 minutes and rebuilds; the whole redeploy takes about 7 minutes. During the rebuild the site returns 502.
3. **Check it:**
   ```sh
   curl -s https://<your domain>/api/health
   ```
   Then sign in with a test account and open the screens the release changed.
4. **If it fails:** read the build and start logs in Homedroid. To go back, revert the merge on `main` with a pull request; Homedroid redeploys the previous code. If a migration did damage, restore the dump with the app stopped:
   ```sh
   gunzip -c /var/lib/composa/backups/composa-<date>.sql.gz | mariadb -h 127.0.0.1 -u composa -p composa
   ```

The database, uploads and keys live in `/var/lib/composa`, outside the app folder, so redeploys keep them. The keys (`/var/lib/composa/keys`) are not in the dumps: copy them somewhere private after the first start, and again every few months (ASP.NET adds a new key about every 90 days).

## Backoffice (admins)

Admins see every account at **/admin** and can suspend or reactivate it, sign it out everywhere, revoke its API keys, reset its two-factor and passkeys, hand over its design systems, and delete it. Every action asks for a reason and is kept in the admin log.

1. Give the API the first admin's email (comma-separated for several):
   - **Homedroid:** environment variable `Admin__Emails`.
   - **Docker:** `ADMIN_EMAILS` in `.env`, passed to the API as `Admin__Emails`.
   - **Local:** `Admin__Emails=<email> dotnet run --project apps/api/src/Composa.Api`.
2. Prove the address: sign up with Google using it, or sign in to the existing account and connect Google in **Account settings**. A listed address counts only once it's verified this way, so someone who registered it first gets nothing. This needs [Google sign-in](#google-sign-in); without it, make the first admin in the database (`UPDATE Users SET IsAdmin = 1 WHERE Email = '<email>';`).
3. Turn on two-factor or add a passkey, then sign out and sign in again with it: the backoffice only opens for sessions that signed in with a two-factor code or a passkey.
4. That admin can make other accounts admins in the backoffice.

Addresses in `Admin__Emails` are always admins, can't be removed in the backoffice, and nobody can register or switch to them with a password. Admins can't act on themselves or on other admins (except granting or removing admin). Account activity (sign-ins, failed sign-ins, security changes) is kept 90 days; admin actions are kept for good.

## Google sign-in

Optional, on any of the setups above. Until both values are set, the "Continue with Google" button stays hidden.

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), set up the **OAuth consent screen** (external, app name "Composa", scopes `openid`, `email`, `profile`; no sensitive scopes), then **Create credentials → OAuth client ID → Web application**.
2. Under **Authorized redirect URIs**, add `https://<your domain>/api/auth/signin-google`. For local development, also add `http://localhost:5175/api/auth/signin-google`. No JavaScript origins are needed: the browser never talks to Google's APIs directly.
3. Give the API the client ID and secret, and keep the secret out of the repository:
   - **Homedroid:** environment variables `Google__ClientId` and `Google__ClientSecret`.
   - **Docker:** `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`.
   - **Local:** start the API with `Google__ClientId=<id> Google__ClientSecret=<secret> dotnet run --project apps/api/src/Composa.Api`.
4. Restart the API, then open the sign-in page: the button appears.

How accounts are matched:
- A Google account is remembered by its permanent Google ID, not its email.
- Signing in with Google creates an account if the Google email is verified and no Composa account uses it.
- If a Composa account already has that email, it isn't linked automatically: the owner signs in with their password and connects Google in **Account settings**.
- Two-factor authentication still asks for its code after Google.
- An account created with Google has no password until its owner confirms with Google and sets one in Account settings. Changing the email, passkeys, two-factor and deleting the account need that password.

Turning Google off again (removing the two values) hides the button, and accounts created with Google that never set a password can't sign in until it's back. Rolling the `GoogleSignIn` migration back has the same effect on those accounts, permanently.

If the redirect fails with `redirect_uri_mismatch`, the API is building an `http://` address: check that the proxy sends `X-Forwarded-Proto: https` and `ForwardedHeaders__Enabled=true` is set.

## 3. Any other server (Docker)

For a VPS or any Linux host with Docker. Run the images CI published; there is no build on the server.

### First setup (once)

```sh
git clone https://github.com/changco0987/composa.git && cd composa   # only docker-compose.yml and .env.example are used
cp .env.example .env              # strong, unique MYSQL_PASSWORD and MYSQL_ROOT_PASSWORD; COMPOSA_TAG=latest
echo <token with read:packages> | docker login ghcr.io -u <github-user> --password-stdin
docker compose pull && docker compose up -d
```

Put TLS in front of port 8080 with a reverse proxy (Caddy, nginx, Traefik or a load balancer):

- Proxy everything to `http://127.0.0.1:8080` and set `X-Forwarded-Proto: https`, so cookies are marked `Secure`.
- Don't publish the API or database ports; only the web container listens.
- Passkeys need HTTPS and a stable hostname. If the proxy changes the `Host` header, set `Passkeys__ServerDomain=<your domain>` and `Passkeys__Origins__0=https://<your domain>` on the `api` service.
- Rate limits and the per-network sign-in lockout key on the client IP. Behind your proxy every visitor arrives from the proxy's address, so they share one budget: on a busy server raise `RateLimit__WritePerMinute` (default 300) and `RateLimit__SearchPerMinute` (default 60) on the `api` service.
- Hosting the web app and the API on different sites isn't supported by the default setup (it needs `Cors__Origins__0` and `SameSite=None` cookies).

### Each release

1. **Back up the database and the keys:**
   ```sh
   docker compose exec -T db sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction composa' | gzip > composa-$(date +%F-%H%M).sql.gz
   docker compose cp api:/keys ./keys-backup
   ```
2. **Pin the version you're leaving,** so you can return to it: note the running images' `sha-<commit>` tag (from the merge commit, or with `docker compose images`).
3. **Update:**
   ```sh
   git pull                                   # picks up compose file changes, if any
   docker compose pull && docker compose up -d
   ```
4. **Check it:** `curl -s https://<your domain>/api/health`, `docker compose logs api --since 10m` (look for the migration lines and no errors), then sign in and open the screens the release changed.
5. **Roll back:**
   ```sh
   COMPOSA_TAG=sha-<previous commit> docker compose up -d
   ```
   If the release's migration is not backward compatible (the release notes say so), restore the dump too:
   ```sh
   gunzip -c composa-<date>.sql.gz | docker compose exec -T db sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" composa'
   ```

To test a change before production, build the `sandbox` branch on a second server (`git checkout sandbox && docker compose up -d --build`).
