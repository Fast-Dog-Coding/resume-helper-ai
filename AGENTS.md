# AGENTS.md: Candidate Concierge

Agent instructions for this repo. Repo-specific rules live at the end of this file. If `CLAUDE.md` is added later, it must contain only `@AGENTS.md`.

## Project basics

Candidate Concierge is an Express/EJS chat app that answers questions about Grant Lindsay's skills and work, using OpenRouter Chat Completions and a `resume-master` JSON projection.

**Stack:** Node 26 (`^26.13.0`), Express 4, EJS, MongoDB/Mongoose, Winston, Helmet, OpenAI SDK pointed at OpenRouter, vendored `@fastdogcoding/resume-master`.

**Default branch:** `develop`. Open pull requests against `develop`, never `main`.

**Working directory:** repo root.

| Path                                                | Role                                                                                                                    |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `app.js`                                            | Express app (Vercel entry)                                                                                              |
| `bin/www`                                           | Local HTTP server                                                                                                       |
| `config/`                                           | Env validation, logger, context builder, UI strings, and the chatbot persona prompt `instructions.md` (not agent rules) |
| `controllers/`, `routes/`, `middleware/`, `models/` | Request path and Mongo models                                                                                           |
| `public/`                                           | Browser CSS/JS                                                                                                          |
| `views/`                                            | EJS templates                                                                                                           |
| `packages/resume-master/`                           | Vendored projection client                                                                                              |
| `scripts/`                                          | DB sync script                                                                                                          |
| `test/`                                             | `node --test` suite                                                                                                     |
| `docs/`                                             | Privacy copy and plans                                                                                                  |

```bash
npm ci
npm test
npm start
npm run sync:db
npm run dev:vercel
npm run lint    # fails on any warning
npm run format
```

## Working rules

- No pull request until the owner (Grant) approves it.
- Multi-commit work follows a static plan file in `docs/plans/`. Each step is one small commit; update the plan between steps, not mid-run, and check off finished steps.
- Node 26: check `node -v` (must print `v26.x`) before installing, building, or testing.
- Keep changes scoped to the task; match existing code style.
- Never commit secrets or `.env*` files, and never print secret values.
- Add or update tests for the code you change. Test behaviour, not implementation details. Tests must never call live OpenRouter, `resume-master`, `writing-style`, or MongoDB.
- Don't add a dependency for something the standard library already does.
- Remove obsolete code, workarounds, and unused dependencies rather than keeping them "just in case".

## Branching and versions

- `develop` is the integration branch; `main` is production only. Branch topic work from `develop` as `feature/*`, `fix/*`, or `chore/*`, and open PRs into `develop`, never `main`.
- Releases are a `develop` -> `main` PR. Bump semver in `package.json` (and lockfile root version) only for a release or when Grant asks, never mixed into a feature/fix/chore PR.
- This repo uses `v`-prefixed tags on `main` (`v2.0.0`, `v2.1.0`), so keep matching `vX.Y.Z`. Never move or delete a published tag, and never force-push `develop` or `main`.

## Lint policy

1. Audit rules against current best practice (strict where appropriate, relaxed where we can); every rule is `error` or `off`, zero warnings (`npm run lint` runs `eslint . --max-warnings=0`).
2. Always follow enabled rules in every language and framework.
3. Enforce them: no PR if linting fails.

No inline disables (`eslint-disable`, `eslint-disable-next-line`, etc.) or ignore entries to dodge rules.

Appeals process: appeal in the PR description (rule name, file, reason); Grant decides **Relax** (config change + one-line comment + row in `docs/lint-rules.md`) or **Comply**.

## Before finishing

On Node 26: `node -v`, `npm ci`, `npm run lint`, `npm test`. Confirm no secrets/`.env*` staged, no new inline disables/ignore entries, no PR opened without Grant's approval.

## Repo-specific

- Express/EJS: keep the four-argument error handler (`_next`); CSP nonces stay in `views/home.ejs`.
- `config/instructions.md` is the chatbot persona prompt (not agent rules) and must not be Prettier-wrapped; after editing it, run `npm run sync:db` against a real DB (never from tests).
- Demo and tests must never call real `resume-master` or `writing-style` endpoints.
- `packages/resume-master/` is a vendored generated client; do not hand-edit it.
- Vercel: `vercel.json` routes to `app.js` (`maxDuration: 300`); static assets live in `public/`; production deploys from `main` (see `DEPLOYMENT.md`). Never put Vercel tokens in CI for the lint workflow.
