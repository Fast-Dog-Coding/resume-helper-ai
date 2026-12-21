# Lint rules

ESLint 10 flat config for Candidate Concierge. Config file: `eslint.config.mjs`.

## Lint policy

1. Every enabled rule is `error` or `off`. There is no `warn` severity.
2. `npm run lint` runs `eslint . --max-warnings=0`. Any warning fails the run.
3. No inline `eslint-disable`, `eslint-disable-next-line`, `eslint-disable-line`, or file-level disable comments.

### Appeals

If a rule is wrong for this repo, appeal it in the pull request description with the rule name, file, and reason. Grant accepts or rejects.

- **Accept (comply):** the rule stays `error` and the code changes.
- **Accept (relax):** the rule turns `off` in `eslint.config.mjs`, with a one-line comment, and a row is added to the appeals log below.
- **Reject:** the finding stays and the code must comply.

Do not add an ignore entry or an inline disable to dodge a rule.

## Enabled rules and overrides

Base: `@eslint/js` `recommended`, then `eslint-config-prettier` last so formatting rules stay off.

Files: `**/*.{js,mjs,cjs}` and the extensionless CommonJS entry `bin/www`.

| Scope                                  | `sourceType` | Globals                                                  |
| -------------------------------------- | ------------ | -------------------------------------------------------- |
| `**/*.js`, `bin/www` (Node / CommonJS) | `commonjs`   | `globals.node`                                           |
| `**/*.mjs` (ESM)                       | `module`     | `globals.node`                                           |
| `public/js/**` (browser)               | `script`     | `globals.browser` plus `marked` (`readonly`, CDN script) |

Extra rules, all `error`:

| Rule             | Options                                                                            |
| ---------------- | ---------------------------------------------------------------------------------- |
| `eqeqeq`         | `always`                                                                           |
| `no-unused-vars` | `argsIgnorePattern`, `varsIgnorePattern`, and `caughtErrorsIgnorePattern` are `^_` |
| `no-console`     | fully enabled (no allowed methods)                                                 |

## Ignored paths

| Path                        | Why                                                                        |
| --------------------------- | -------------------------------------------------------------------------- |
| `packages/resume-master/**` | Vendored generated client. Re-vendor from resume-master; do not hand-edit. |
| `logs/`                     | Runtime log output. Gitignored.                                            |
| `coverage/`                 | Test coverage output.                                                      |
| `node_modules/`             | Installed dependencies.                                                    |

## Appeals log

| Date | Rule | File | Request | Decision | Decided by |
| ---- | ---- | ---- | ------- | -------- | ---------- |
|      |      |      |         |          |            |
