## What and why

<!-- What does this change, and why? Link the issue it closes. -->

## How it was tested

- [ ] `pnpm typecheck` and `pnpm test`
- [ ] `dotnet test apps/api` (if the API changed)
- [ ] e2e (`cd apps/web && npx playwright test`) for user-facing changes

## Checklist

- [ ] Targets `development` from a `feature/*`, `fix/*`, `chore/*` or `docs/*` branch
- [ ] No secrets, tokens, passwords, personal data or hostnames in code, tests or screenshots
- [ ] Database changes come with an EF Core migration that only adds, or explains why not
