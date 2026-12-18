# Release notes

Newest first. Each entry lists what changed, then what to do when you deploy it. The general steps for each environment are in [deployment.md](deployment.md).

## 2026-12-18: search, back links, editor suggestions, passkeys, two-factor sign-in

`main` at `1c0c679` (pull requests #59 and #61, released through #60 and #62).

### What's new

- **Search everywhere:** press Ctrl+K (⌘K on a Mac), or use the search button in the header, to jump to any design system, component, doc page, token or app page.
- **Back links** on detail pages: a component, Shared styles, a doc page, a release comparison, a release's components and docs, API keys and Account settings.
- **Code editor suggestions:** the CSS and HTML editors suggest the design system's CSS variables and class names and show their values on hover. The raw token JSON editor checks the file against the token format and underlines mistakes.
- **Passkeys:** add a passkey in Account settings → Sign-in security, then use "Sign in with a passkey" on the sign-in page; no password needed.
- **Two-factor sign-in:** turn on an authenticator app code (TOTP) in Account settings. You get 10 one-time recovery codes. Turning it on signs out your other sessions. Repeated wrong codes lock sign-in for a while, and the lock gets longer each time.
- **Account settings** uses two columns on large screens.

### Fixes

- CSS variable suggestions sometimes didn't appear while the editor was still loading.

### Deploying this release

**Database:** migration `TwoFactorAndPasskeys` adds four columns to `Users` (`TotpSecret`, `TwoFactorEnabled`, `LastTotpStep`, `LockoutCount`) and the tables `Passkeys` and `RecoveryCodes`. It only adds, and the API applies it on start. Back up the database before you deploy.

**Settings:** none required. Passkeys use the site's own hostname. Behind a proxy that changes the `Host` header, set `Passkeys__ServerDomain=<your domain>` and `Passkeys__Origins__0=https://<your domain>`.

**Keys:** two-factor secrets are encrypted with the data-protection keys. If the keys are lost, two-factor users can still sign in with a recovery code, then set up two-factor again. Back up the keys together with the database.

**Per environment:**

| Environment | Steps |
|---|---|
| Local | `git pull`, `pnpm install` (adds `qrcode`), `dotnet tool run dotnet-ef database update --project src/Composa.Api` in `apps/api`, then restart the API and `pnpm dev`. Passkeys work on `localhost` only, not on a LAN IP. |
| Homedroid | `sh deploy/homedroid/backup.sh once`, merge to `main`, wait about 7 minutes for the redeploy, then check `/api/health` and sign in. Nothing to change in Homedroid's settings. |
| Other server (Docker) | Back up the database and `/keys`, then `docker compose pull && docker compose up -d`. Check that `docker compose logs api` shows the migration, then check `/api/health`. Passkeys need HTTPS. |

**Rollback:** the previous version runs against the new database, because the new columns have defaults and the old code ignores the new tables. But while it runs, accounts with two-factor turned on sign in with their password alone. Roll back only briefly, or restore the backup taken before the deploy.

**After deploying, check:**

1. `GET /api/health` returns `ok`.
2. The sign-in page shows "Sign in with a passkey".
3. Ctrl+K opens search.
4. In Account settings, turn two-factor on, sign in with a code in a private window, then turn it off again.
