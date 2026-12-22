# Lint-standard rollout plan

Static plan for bringing Candidate Concierge (`Fast-Dog-Coding/resume-helper-ai`) onto the Fast Dog Coding lint standard. This file is the only change on `chore/lint-standard`. Implementation happens later, one small commit per step, after Grant approves.

Audit date: 2026-12-21. Baseline branch: `develop`.

## 1. Baseline on Node 26

| Item                          | Value                                                                                                                                                       |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `develop` SHA                 | `5ac6ad5aed7c638aa0de37e9739f0945d89b4e90`                                                                                                                  |
| `develop` tip                 | `Merge pull request #49 from Fast-Dog-Coding/cursor/revendor-resume-master-2.2.1-ebee`                                                                      |
| `node -v`                     | `v26.15.1` (nvm `lts/lithium`)                                                                                                                              |
| `npm -v`                      | `11.21.3`                                                                                                                                                   |
| `package.json` name / version | `candidate-concierge` / `2.1.0`                                                                                                                             |
| `engines.node`                | `^26.13.0`                                                                                                                                                  |
| `.nvmrc`                      | `26` (present; matches Node 26)                                                                                                                             |
| `.editorconfig`               | absent                                                                                                                                                      |
| Prettier config               | absent                                                                                                                                                      |
| ESLint config                 | absent                                                                                                                                                      |
| `AGENTS.md` / `CLAUDE.md`     | absent                                                                                                                                                      |
| `.github/workflows`           | none (GitHub API: 0 workflows)                                                                                                                              |
| husky / lint-staged           | absent                                                                                                                                                      |
| GitHub default branch         | `main`                                                                                                                                                      |
| Git tags                      | `v2.0.0`, `v2.1.0` (`v` + semver). `v2.1.0` points at `main` (`e775f95`). `develop` is 11 commits ahead of that tag and still declares `2.1.0`.             |
| Module type                   | CommonJS (`package.json` has no `"type": "module"`). App, tests, scripts, and `bin/www` use `require`.                                                      |
| Vendored client               | `packages/resume-master` `@fastdogcoding/resume-master@2.2.1`, `"type": "module"`, CJS entry `index.cjs`, ESM entry `index.js`. Generated; treat as vendor. |

### `package.json` scripts

| Script       | Command                               |
| ------------ | ------------------------------------- |
| `start`      | `node ./bin/www`                      |
| `dev:vercel` | `npx vercel dev`                      |
| `sync:db`    | `node ./scripts/sync-concierge-db.js` |
| `test`       | `node --test test/*.test.js`          |
| `push-patch` | `npm version patch && git push`       |
| `push-minor` | `npm version minor && git push`       |
| `push-major` | `npm version major && git push`       |

No `lint`, `format`, or `prepare` script.

### `npm ci`

Succeeded on Node 26: `added 161 packages, and audited 163 packages`. Exit 0.

### `npm audit`

Exit 1. **3 critical**, 0 high/moderate/low.

| Package                                             | Severity | Notes                                                                                                                             |
| --------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `mongodb` `3.3.3`–`7.9.0-dev…` (installed `6.21.0`) | critical | GHSA-qmhq-mh7j-xr7c, GHSA-77w5-j825-v4qm, GHSA-c5cf-gf4q-92vj. Direct dependency and nested under `mongoose` / `winston-mongodb`. |
| `mongoose` `5.7.6`–`9.11.4` (installed `8.24.8`)    | critical | Depends on vulnerable `mongodb`.                                                                                                  |
| `winston-mongodb` `>=5.0.1` (installed `7.0.1`)     | critical | Depends on vulnerable `mongodb`.                                                                                                  |

`npm audit fix --force` would install `mongodb@7.10.1` (breaking). Out of scope for the lint rollout; flag for Grant.

### `npm test`

Passed on Node 26 with no live `.env` in the tree:

- 38 tests, 9 suites, 38 pass, 0 fail
- duration ~813 ms
- files: `test/api-error-handler.test.js`, `test/ask-assistant.validation.test.js`, `test/assistant-history.test.js`, `test/assistant-openai.test.js`, `test/context.test.js`, `test/instructions.test.js`, `test/openrouter-models.test.js`, `test/resume-master.test.js`
- no shared test helper

### Existing lint / format / CI / agent files

None of `.editorconfig`, `.prettierrc`, `.prettierignore`, `eslint.config.*`, `.eslintrc*`, `AGENTS.md`, `.github/workflows/*`, `.husky/*`, or `.lintstagedrc*` exist on `develop`.

Tracked editor metadata: `.idea/**` (WebStorm) and `.vscode/launch.json`. `.gitignore` already covers `.DS_Store`, `.env*`, `logs`, `data/`, `.vercel`.

## 2. Test safety

Inspected every file under `test/` plus `app.js`, `config/logger.js`, `config/context.js`, `controllers/assistant.js`, `packages/resume-master`, and the three `scripts/`.

### What `npm test` does today (clean environment)

With no `.env` file and no inherited app secrets:

- Chat tests mock `global.fetch` or inject a fake OpenAI client. `test/assistant-openai.test.js` installs the mock **before** requiring `app.js`.
- Resume-master tests mock `global.fetch`. The case that asserts the production origin `https://resume-master-nu.vercel.app` still uses the mock; it does not open a socket.
- Context tests inject `loadResume` / `getResumeFn`.
- A fetch guard that rejects every non-localhost URL still passed 38/38 in ~761 ms.
- No test calls `getWritingStyle`. The app never imports it. The vendored client still contains that live HTTP helper.

So a clean `npm test` on this audit machine did not call OpenAI, Gemini, OpenRouter, resume-master, or writing-style.

### Unguarded paths (need a dedicated isolation step)

1. **`app.js` loads dotenv.** `require('dotenv').config()` runs when tests `require('../app')`. dotenv does not override keys the test already set, but it **does fill any key the test left unset** from a developer `.env`. A dummy `.env` in a `/tmp` copy did not fail the suite (fixtures won for asserted keys). Isolation is still incomplete: unset keys can become live values.

2. **`config/logger.js` opens Mongo when `MONGODB_CONNECTION` is set at require time.** Several tests delete that key first. `test/context.test.js` requires the logger with no env scrub. With dummy shell env `MONGODB_CONNECTION=mongodb://from-shell.invalid:27017/from-shell`, the suite still passed 38/38, **and** winston-mongodb attempted a real DNS lookup (`getaddrinfo ENOTFOUND from-shell.invalid`). Duration jumped from ~0.8 s to ~30.6 s. A real Atlas URI in the shell or a sourced `.env` would make `npm test` talk to live MongoDB.

3. **No process-wide network fence.** Isolation depends on each test remembering to mock `fetch`. A future test that calls `getCachedResume()` or `processChat()` without a stub would hit `RESUME_SERVICE_URL` (default `https://resume-master-nu.vercel.app`) or `OPENROUTER_BASE_URL` (default `https://openrouter.ai/api/v1`).

4. **Inherited secrets.** Tests that set fixture keys overwrite the shell for those keys. Tests that never set `RESUME_API_KEY` / `OPENROUTER_API_KEY` (`context`, `instructions`, `openrouter-models`, `resume-master`) inherit whatever the parent process has.

5. **Logger side effects.** Tests that load the logger without `LOG_DIR` write `logs/` in the repo root (`combined-*.log`, `error-*.log`, audit JSON). `.gitignore` covers `logs`, so this is local dirt, not a live API call.

6. **`writing-style`.** Unused by the app and by tests today. Isolation should still ban live resume-master hosts so a later import cannot slip through.

**Plan:** add Step 3 (test isolation) before ESLint. Do not treat the current suite as safe on a developer laptop that has `.env` or exported production vars.

## 3. Cleanup candidates

Leave `config/instructions.md` untouched. It is the chatbot persona prompt (Rio / Candidate Concierge), not agent rules.

| Candidate                        | Why                                                                                                                                                            | Suggested action                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `scripts/migrate-knowledge.js`   | Reads gitignored `data/*.md` into Mongo. README/ROADMAP say resume facts now come from resume-master; only the STAR doc stays in Knowledge. Not an npm script. | Ask Grant, then delete if obsolete.                                                                     |
| `scripts/populate-keywords.js`   | Maps legacy `01_`–`06_` knowledge filenames. Sync now deletes every Knowledge doc other than the STAR file. Not an npm script.                                 | Ask Grant, then delete if obsolete.                                                                     |
| Direct `mongodb` dependency      | No app file `require('mongodb')`. `mongoose` and `winston-mongodb` already depend on it. Also the audit root.                                                  | Ask Grant; removing it is a dependency change, not required for lint.                                   |
| `@types/express`                 | JSDoc in `middleware/index.js` uses Express types. Keep unless Grant wants a types-free JS repo.                                                               | Keep.                                                                                                   |
| `.idea/**` (tracked)             | WebStorm project files. `.idea/runConfigurations/bin_www.xml` still opens `http://localhost:3000/` while the app defaults to `3100`.                           | Ask Grant whether to untrack `.idea` or refresh the run config.                                         |
| `.vscode/launch.json`            | JSONC with comments. Useful. Prettier would rewrite it.                                                                                                        | Keep; add to `.prettierignore` or accept format.                                                        |
| `logs/` after tests              | Created by unisolated logger. Already gitignored.                                                                                                              | Isolation step should send test logs to a temp dir.                                                     |
| `.DS_Store`                      | None tracked. Already gitignored.                                                                                                                              | No action.                                                                                              |
| `packages/resume-master/**`      | Vendored generated client, including unused `getWritingStyle`.                                                                                                 | Do not edit by hand. Ignore in ESLint/Prettier. Re-vendor from resume-master when that package changes. |
| `DEPLOYMENT.md` vs `vercel.json` | Doc still shows a 60 s `maxDuration` snippet; `vercel.json` is already `300`.                                                                                  | Docs fix, separate from lint.                                                                           |
| `.idea` run config port 3000     | Stale vs `PORT` default 3100.                                                                                                                                  | Optional cleanup.                                                                                       |
| `README.md` install line         | Says `npm install`; CI should use `npm ci`.                                                                                                                    | Update when adding lint/CI docs.                                                                        |
| `ROADMAP.md`                     | Present. Notes Vercel cutover leftovers and open test gaps.                                                                                                    | Leave for product work.                                                                                 |

No tracked `.DS_Store`, no obsolete lockfiles, no `eslint-disable` comments in the tree.

## 4. ESLint 10 and Prettier dry-run

Dry-run lived in `/tmp` (`eslint@10.17.0`, `@eslint/js@10.0.1`, `eslint-config-prettier@10.2.0`, `globals@17.15.1`, `prettier@3.10.3`). The repo working tree was not modified.

### Repo shape for the config

- JavaScript Express/EJS app, CommonJS.
- `public/js/script.js` is a browser IIFE. Globals: `window`, `document`, `fetch`, `confirm`, `MutationObserver`, plus CDN `marked`.
- `test/*.js` use `node:test` and CommonJS.
- `bin/www` has no extension; the flat config must include it.
- Ignore `node_modules/`, `logs/`, `coverage/`, and `packages/resume-master/**`.

### Policy used for the dry-run

- Every enabled rule is `error` or `off`.
- `eslint . --max-warnings=0`.
- Zero `eslint-disable*` comments (none exist today).
- Base: `@eslint/js` recommended + `eslint-config-prettier` + `globals`.
- Extra: `eqeqeq` (`always`), `no-unused-vars` with `^_` ignore patterns, `no-console`.

### Finding counts

| Config                                                                                                                | Errors | Warnings | Files |
| --------------------------------------------------------------------------------------------------------------------- | ------ | -------- | ----- |
| recommended + prettier only                                                                                           | 5      | 0        | 5     |
| recommended + `eqeqeq` + `no-unused-vars` (`^_`) + `no-console: error`                                                | **9**  | 0        | 6     |
| same, but `no-console` allows `console.error`                                                                         | 6      | 0        | 6     |
| policy plus `curly`, `no-var`, `prefer-const`, `radix`, `no-implicit-coercion`, `object-shorthand`, `prefer-template` | 22     | 0        | 10    |
| vendored `packages/resume-master` recommended                                                                         | 0      | 0        | 0     |

Recommended extras `curly`, `no-var`, `radix`, and `no-implicit-coercion` produced **0** findings. `prefer-const`, `object-shorthand`, and `prefer-template` produced the extra 13. Prefer enabling the 9-finding policy first; treat `prefer-template` / `object-shorthand` as optional later.

### Every finding (policy config: recommended + eqeqeq + no-unused-vars `^_` + no-console)

| File                         | Line | Rule                | Brief fix                                                                                                                         |
| ---------------------------- | ---- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `app.js`                     | 96   | `no-unused-vars`    | Express error handler must keep the fourth arg. Rename `next` to `_next`.                                                         |
| `app.js`                     | 104  | `no-console`        | Replace `console.error(err.message)` with `logger.error`.                                                                         |
| `app.js`                     | 106  | `no-console`        | Replace `console.error(err.stack)` with `logger.error`.                                                                           |
| `config/context.js`          | 68   | `no-unused-vars`    | `stripResumeMeta` destructures unused `meta`. Use `const { meta: _meta, ...resumeData }` or omit via rest without binding `meta`. |
| `config/openRouterModels.js` | 17   | `eqeqeq`            | `value == null` → `value === null \|\| value === undefined` (keep the nullish check).                                             |
| `public/js/script.js`        | 80   | `no-unused-vars`    | Unused catch binding `e`. Use `catch {` or `catch (_e)`.                                                                          |
| `public/js/script.js`        | 216  | `no-console`        | Drop `console.error` in `handleError`, or route UI errors only through `addMessage`.                                              |
| `routes/api.js`              | 5    | `no-unused-vars`    | Remove unused `const logger = require('../config/logger')`.                                                                       |
| `test/instructions.test.js`  | 68   | `no-useless-escape` | `/^[{\[]/` → `/^[{[]/`.                                                                                                           |

If `no-console` is set to `['error', { allow: ['error'] }]`, the three `console.error` findings disappear and 6 findings remain. Prefer fixing the call sites so `no-console` can stay fully `error`.

Strict-only extras (not in the 9):

| File                           | Line           | Rule               | Brief fix                                                         |
| ------------------------------ | -------------- | ------------------ | ----------------------------------------------------------------- |
| `bin/www`                      | 61, 85         | `prefer-template`  | Use template literals for bind messages.                          |
| `config/logger.js`             | 33, 39, 73, 77 | `prefer-template`  | Use template literals for log format strings and `LOG_DIR` paths. |
| `middleware/index.js`          | 37             | `prefer-template`  | `` `${iv.toString('hex')}:${encrypted}` ``.                       |
| `public/js/script.js`          | 22             | `prefer-template`  | `` `${newHeight}px` ``.                                           |
| `scripts/migrate-knowledge.js` | 34             | `prefer-const`     | `existingDoc` is never reassigned. Moot if the script is deleted. |
| `scripts/migrate-knowledge.js` | 43–44          | `object-shorthand` | `{ title, content, sortOrder }`. Moot if the script is deleted.   |

### Prettier dry-run

App JS census (excluding vendored client): 26 files, 2941 lines, **707** single-quote-leaning lines vs **28** double-quote-leaning lines. `config/ui.js` is the main double-quote file (apostrophes in dad jokes). Semicolons are the norm. Indent is mixed: `app.js`, tests, and `public/js/script.js` lean 2-space; `config/context.js`, models, and `scripts/` use 4-space. 147 lines exceed 80 columns; 43 exceed 100; max line length 213.

`prettier --check` on the tree (ignoring `node_modules`, `package-lock.json`, `packages/resume-master`, `logs`):

| Options                                 | Files that would change                   |
| --------------------------------------- | ----------------------------------------- |
| `printWidth: 80`, `singleQuote: true`   | 35                                        |
| `printWidth: 80`, `singleQuote: false`  | 34 (`config/ui.js` already double-quoted) |
| `printWidth: 100`, `singleQuote: true`  | 35                                        |
| `printWidth: 100`, `singleQuote: false` | 34                                        |

JS-only rewrite cost (27 files including `bin/www`):

| Options                                           | JS files changed | Diff lines |
| ------------------------------------------------- | ---------------- | ---------- |
| width 80, single quotes, default trailing commas  | 27               | 2885       |
| width 80, double quotes                           | 26               | 4278       |
| width 100, single quotes, default trailing commas | 27               | 2450       |
| width 100, double quotes                          | 26               | 4049       |
| width 100, single quotes, `trailingComma: es5`    | 27               | 2376       |
| width 100, single quotes, `trailingComma: none`   | 26               | 1920       |

EJS: Prettier has no parser for `views/*.ejs`. Markdown: Prettier would rewrite `config/instructions.md`.

**Recommendation (pending Grant):**

```json
{
  "printWidth": 100,
  "singleQuote": true,
  "semi": true,
  "trailingComma": "none",
  "tabWidth": 2
}
```

Why: single quotes match the JS majority; width 100 produces less churn than 80; `trailingComma: none` is closest to current JS. `tabWidth: 2` will reindent the 4-space files; that is the main format-pass cost.

`.prettierignore` should include `package-lock.json`, `packages/resume-master/`, `logs/`, `views/*.ejs`, and **`config/instructions.md`**.

## 5. AGENTS.md plan

Add `AGENTS.md` in Step 1 with these sections.

### Project basics

- **What:** Candidate Concierge — Express/EJS chat app that answers questions about Grant Lindsay’s skills and work, using OpenRouter Chat Completions and a resume-master JSON projection.
- **Stack:** Node `^26.13.0`, Express 4, EJS, MongoDB/Mongoose, Winston, Helmet, OpenAI SDK 7 pointed at OpenRouter, vendored `@fastdogcoding/resume-master`.
- **Default / integration branch:** integration is `develop`; production is `main`. GitHub’s default branch is currently `main` (open question).
- **Layout:**

| Path                                                | Role                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `app.js`                                            | Express app (Vercel entry)                                                         |
| `bin/www`                                           | Local HTTP server                                                                  |
| `config/`                                           | Env validation, logger, context builder, UI strings, **chatbot** `instructions.md` |
| `controllers/`, `routes/`, `middleware/`, `models/` | Request path and Mongo models                                                      |
| `public/`                                           | Browser CSS/JS                                                                     |
| `views/`                                            | EJS templates                                                                      |
| `packages/resume-master/`                           | Vendored projection client                                                         |
| `scripts/`                                          | DB sync and legacy knowledge scripts                                               |
| `test/`                                             | `node --test` suite                                                                |
| `docs/`                                             | Privacy copy and plans                                                             |

- **Commands:** `npm ci`, `npm test`, `npm start`, `npm run sync:db`, `npm run dev:vercel`. After lint lands: `npm run lint`, `npm run format`.

### Working rules

- No pull request without Grant’s approval.
- Static plans live in `docs/plans/`.
- Use Node 26 (`.nvmrc`).
- Keep changes scoped to the asked step.
- Never commit secrets or print `.env` values.
- Keep `npm test` green; tests must not call live OpenRouter, resume-master, writing-style, or Mongo.
- Do not add dependencies unless the step requires them.
- Remove obsolete code in the same change that replaces it.

### Branching and versions

- `develop` is the integration branch. Feature branches start from `develop` and merge back to `develop`.
- `main` is production. Releases go `develop` → `main`.
- Versions are semver in `package.json`. Git tags use `v` + semver (`v2.1.0`).
- `npm version` scripts exist; do not run them unless Grant asks for a release.

### Lint policy

1. Every enabled rule is `error` or `off`.
2. `npm run lint` is `eslint . --max-warnings=0`.
3. No inline `eslint-disable*` comments. If a rule is wrong for this repo, appeal it.

Appeals process: record the rule, file, and reason in `docs/lint-rules.md`; Grant accepts (rule stays `error` and the code changes, or the rule turns `off` in config) or rejects.

### Before finishing

- Node 26, `npm run lint`, `npm test`.
- No secrets in the diff.
- No drive-by refactors.

### Repo-specific

- Express/EJS: keep the four-argument error handler; CSP nonces stay in `views/home.ejs`.
- `config/instructions.md` is the chatbot persona prompt. Do not treat it as agent rules. Do not Prettier-wrap it. After editing it, run `npm run sync:db` against a real database (never from tests).
- Demo and tests must never call the real resume-master or writing-style services.
- Vercel: `vercel.json` sends `app.js` as the function (`maxDuration` 300). Static files live in `public/`. Production host is Vercel; see `DEPLOYMENT.md`. Do not put Vercel tokens in CI for the lint workflow.

## 6. Step-by-step rollout

Each step is one commit, verified on Node 26 (`node -v` → `v26.x`). Do not start a later step until the previous one is green. Do not open a PR without Grant’s approval.

- [x] **Step 1: Add `AGENTS.md`**
  - Write the sections in §5.
  - Verify: file exists; `config/instructions.md` unchanged; `npm test` still 38/38.

- [x] **Step 2: Pin editor and Prettier config**
  - Confirm `.nvmrc` is `26`.
  - Add `.editorconfig` (utf-8, lf, 2-space, trim trailing whitespace, final newline).
  - Add `.prettierrc` with the Grant-approved options (proposal in §4).
  - Add `.prettierignore` (`package-lock.json`, `packages/resume-master/`, `logs/`, `views/*.ejs`, `config/instructions.md`).
  - Do **not** run `prettier --write` yet.
  - Verify: `npx prettier --check` reports the expected drift; `config/instructions.md` is ignored.

- [x] **Step 3: Test safety / isolation**
  - Add a test preload (for example `test/setup-isolation.js`) loaded from `npm test`.
  - Unset or replace live keys: `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, `RESUME_API_KEY`, `RESUME_SERVICE_URL`, `MONGODB_CONNECTION`, `MONGODB_DB_NAME`, `COOKIE_ENCRYPTION_KEY`.
  - Point Mongo at an unroutable fixture only in tests that need the variable present; otherwise leave it unset so winston-mongodb does not connect.
  - Set `LOG_DIR` to a temp directory.
  - Install a fetch/HTTP fence that fails any request whose host is not `127.0.0.1` / `localhost`, unless the test replaced `fetch` with a mock.
  - Skip dotenv during tests (`DOTENV_CONFIG_PATH` to a missing file, or load dotenv only when `NODE_ENV !== 'test'`).
  - Verify on Node 26: `npm test` passes with a dummy `.env` present **and** with dummy production-like shell vars; a fetch guard reports zero external URLs; no Mongo DNS lookup; `logs/` is not written in the repo root.

- [x] **Step 4: Cleanup (after Grant answers §8)**
  - Delete obsolete scripts only if Grant agrees.
  - Drop unused direct `mongodb` only if Grant agrees.
  - Untrack or refresh `.idea` only if Grant agrees.
  - Verify: `npm test` still green; `npm ci` still works.

- [x] **Step 5: ESLint 10 flat config**
  - Add devDependencies: `eslint@10`, `@eslint/js`, `eslint-config-prettier`, `globals`.
  - Add `eslint.config.js` (CommonJS repo: use `eslint.config.mjs` or `"type"`-safe flat config). Ignore vendor, logs, coverage.
  - Browser override for `public/js/**`.
  - Enable recommended + `eqeqeq: ['error','always']` + `no-unused-vars` with `^_` patterns + `no-console: error`. All severities `error` or `off`.
  - Add `docs/lint-rules.md` (enabled rules, ignore patterns, appeals table).
  - Add `"lint": "eslint . --max-warnings=0"`.
  - Verify: `npm run lint` fails with the known findings only; no warnings.

- [x] **Step 6: Fix ESLint findings**
  - Apply the nine policy fixes in §4. No inline disables.
  - Verify: `npm run lint` exits 0; `npm test` exits 0.

- [x] **Step 7: Prettier format pass**
  - Add `"format": "prettier --write ."`.
  - Run the format script once. Do not reflow `config/instructions.md`.
  - Verify: `npx prettier --check .` exits 0; `npm run lint` and `npm test` still pass.

- [x] **Step 8: CI workflow**
  - Add `.github/workflows/ci.yml`: Node from `.nvmrc`, `npm ci`, `npm run lint`, `npm test`. No secrets. No live API env.
  - Verify: workflow file has no secret references; local Node 26 sequence matches CI.

- [x] **Step 9: husky + lint-staged (only after lint is green)**
  - Add `"prepare": "husky"`, `.husky/pre-commit`, `.lintstagedrc.json` (eslint + prettier on staged files).
  - Verify: hook runs `eslint --max-warnings=0` on staged JS; a clean commit succeeds.

## 7. Appeals log

| Date | Rule | File | Request | Decision | Decided by |
| ---- | ---- | ---- | ------- | -------- | ---------- |
|      |      |      |         |          |            |

## 8. Open questions for Grant

1. Switch GitHub’s default branch from `main` to `develop`? `develop` is the integration branch and is ahead of `main`; GitHub still defaults to `main`.
2. Prettier: accept `printWidth: 100`, `singleQuote: true`, `semi: true`, `trailingComma: "none"`, `tabWidth: 2`? Alternatives: width 80 (more wrapping) or `trailingComma: "all"` (Prettier default, more churn).
3. Cleanup deletions: remove `scripts/migrate-knowledge.js` and `scripts/populate-keywords.js`? Drop the unused direct `mongodb` dependency (also the audit root)? Untrack `.idea/`?
4. Enable extra ESLint rules now (`prefer-template`, `object-shorthand`, `prefer-const`) or only the 9-finding policy set?
5. `no-console`: fix the three `console.error` sites, or allow `console.error`?
6. Should each implementation step use `grok-4.7` with low effort?
7. `npm audit` reports 3 critical `mongodb` / `mongoose` / `winston-mongodb` issues. Handle in this lint rollout or as a separate dependency step?
8. `package.json` is still `2.1.0` on `develop` after 11 commits past tag `v2.1.0`. Bump as part of this work or leave versioning to the next release?
