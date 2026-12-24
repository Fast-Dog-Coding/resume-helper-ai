# MongoDB audit remediation plan

Static plan for clearing npm-audit findings from the MongoDB Node driver in Candidate Concierge (`Fast-Dog-Coding/resume-helper-ai`). Implementation happens in small commits, one step at a time. **No PR until Grant approves opening it.**

Decision date: 2026-12-22 (Grant). Baseline branch: `develop`.

## Decision

- Use a **custom Winston transport** that writes through the existing **mongoose connection**.
- MongoDB logs go to the database named by `MONGODB_DB_NAME` (same DB as the app).
- **Remove `winston-mongodb`** after the custom transport is wired.
- Do **not** add an npm `overrides` entry for `mongodb`.
- Do **not** use `npm audit fix --force`.
- Do **not** downgrade `winston-mongodb` as a workaround.

## Advisories (context)

`npm audit` reported critical/high/moderate findings from MongoDB driver 6.x, pulled in by:

| Package           | Role                          | Driver pull                     |
| ----------------- | ----------------------------- | ------------------------------- |
| `mongoose` 8.x    | App ODM                       | `mongodb` ~6.20 / installed 6.x |
| `winston-mongodb` | Winston MongoDB log transport | `mongodb` ^6.5                  |

Relevant advisories include `GHSA-qmhq-mh7j-xr7c`, `GHSA-77w5-j825-v4qm`, and `GHSA-c5cf-gf4q-92vj`. No 6.x driver clears all of them; driver **>= 7.9** is required. Mongoose 9.13.6 depends on `mongodb` ~7.9 (installs 7.9.1). Latest mongoose 8 still depends on driver 6.x.

## Steps

### Step 1 — Mongoose 9 upgrade (this step)

- [x] Branch `chore/mongoose-9` from `develop`.
- [x] Upgrade `mongoose` to `^9.13.6` (or a later 9.x if 9.13.6 is unavailable).
- [x] Confirm `npm ls mongodb` shows the driver mongoose uses is `>= 7.9.1`.
- [x] Fix mongoose 9 incompatibilities only (no Winston/logging changes):
  - `models/Knowledge.js`: async `pre('save')` must not take or call `next` (mongoose 9 no longer passes `next` to pre hooks).
  - `scripts/sync-concierge-db.js`: replace deprecated `new: true` with `returnDocument: 'after'`.
  - Scan for other removed/deprecated mongoose 8 APIs and fix only what mongoose 9 requires.
- [x] Leave `config/logger.js` and `winston-mongodb` unchanged.
- [x] After this step, `npm audit` may still report the `winston-mongodb` / driver 6.x finding — that is expected.
- [x] Lint (`--max-warnings=0`) and tests pass on Node 26; no package version bump; no real DB in tests.

### Step 2 — Custom MongoDB Winston transport

- [x] Add `config/mongo-log-transport.js` that writes via `mongoose.connection`.
- [x] Switch `config/logger.js` to the custom transport.
- [x] Remove `winston-mongodb` from dependencies.
- [x] Unit tests with a **fake** connection only (never connect to MongoDB).
- [x] Stored log documents must keep today's shape:

  ```js
  {
    timestamp: Date,
    level,
    message,
    metadata: {
      timestamp: '<formatted string>',
      stack? // optional
    }
  }
  ```

- [x] Collection: `server_logs`.
- [x] Level: `warn` (same threshold as today).
- [x] Queue logs until the connection is ready; cap the queue; report insert failures without crashing.
- [x] Do not duplicate error text in `message`.

### Step 3 — Optional live check

- Live check on a **non-production** database only, with Grant's explicit go-ahead.
- Not required to close the audit plan.

## Constraints (all steps)

- Follow `AGENTS.md` and the lint policy: lint must pass with `--max-warnings=0`. Never disable a lint rule inline or use `--no-verify`.
- Tests must never touch a real database or live services.
- Do not bump the package version as part of this work.
- Node version is the one in `.nvmrc` (`26`).
- Keep each step small and focused.
- No PR until Grant approves opening it.

## Notes for Step 2

- After Step 1, mongoose brings `mongodb@7.9.1`; `winston-mongodb@7.0.1` still nests `mongodb@6.x` and keeps audit findings until removed.
- Prefer writing through `mongoose.connection` (or `mongoose.connection.db`) so logs land in `MONGODB_DB_NAME` without a second connection string parse path.
- Preserve the existing document shape above so historical `server_logs` queries stay valid.
