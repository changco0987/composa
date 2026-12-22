# Contributing

Thanks for your interest in Composa. Issues and pull requests are welcome; every contribution is reviewed and approved by the maintainer before it merges.

## How changes flow

```
your fork: feature/* ──PR──▶ development ──PR──▶ sandbox ──PR──▶ main
```

1. Fork the repository and branch from `development` (`feature/…`, `fix/…`, `chore/…` or `docs/…`).
2. Open a pull request **into `development`**. Pull requests into `sandbox` or `main` are closed: only the maintainer promotes changes through those stages.
3. CI (build, tests, e2e) and the **PR flow** check must pass, and the maintainer must approve. For a first-time contributor, CI runs only after the maintainer approves it.
4. Keep each pull request to one change, with tests for new behaviour. Follow the setup in the [README](README.md#getting-started).

For anything larger than a small fix, open an issue first so we can agree on the approach.

## Rules

- Never commit secrets, tokens, passwords, `.env` files, personal data or real hostnames. Use the placeholders in `.env.example`.
- Database changes need an EF Core migration; prefer changes that only add.
- Report security problems privately: see [SECURITY.md](SECURITY.md).

## Your contribution

By opening a pull request you confirm the work is your own, and you allow the maintainer to use, change and distribute it as part of Composa under any terms. The repository itself has no open-source license; see the [README](README.md#license).
