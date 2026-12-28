# Deploying Candidate Concierge to Vercel

This app is configured for [Vercel Express](https://vercel.com/docs/frameworks/backend/express) deployment. Static assets in `public/` are served from the CDN; the Express app runs as a serverless function via [`app.js`](app.js).

For Fast Dog Coding’s broader hosting strategy, see [HOSTING.md](HOSTING.md).

## Prerequisites

- A [Vercel account](https://vercel.com/signup) (GitHub login recommended)
- This repository pushed to GitHub
- [OpenRouter](https://openrouter.ai/) API key
- [MongoDB Atlas](https://www.mongodb.com/atlas) cluster (Network Access must allow Vercel — use `0.0.0.0/0` or Atlas’s Vercel integration)
- **Pro plan ($20/mo)** recommended for production chat (custom domains, better logs; see [HOSTING.md](HOSTING.md)). With Fluid compute (Vercel’s default), Hobby already allows up to 300s function duration.
- **Node.js ^26.13.0** (Active LTS) — pinned in [`package.json`](package.json) `engines`. Vercel supports 26.x for builds and Functions and uses it as the default for new projects. `engines.node` overrides the version in Project Settings.

## 1. Create the Vercel project

1. Sign in at [vercel.com](https://vercel.com) and click **Add New → Project**.
2. Import this Git repository.
3. Framework preset should auto-detect **Express**. No custom build command is required.
4. Do **not** deploy yet — add environment variables first (step 2).

### CLI alternative

```bash
npm ci
npx vercel login
npx vercel link
npx vercel env pull .env.vercel   # optional: pull env vars locally
npx vercel deploy                 # preview
npx vercel deploy --prod          # production
```

Local serverless simulation:

```bash
npm run dev:vercel
```

`npm run dev:vercel` runs `npx vercel dev`. The CLI is not a project dependency; `npx` downloads it.

## 2. Configure environment variables

In Vercel → Project → **Settings → Environment Variables**, add every required variable from [`.env.sample`](.env.sample). Apply to **Production** and **Preview** as needed.

| Variable                | Production value notes                                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_TITLE`             | e.g. `Candidate Concierge`                                                                                                               |
| `APP_HTTP_REFERER`      | Production URL, e.g. `https://candidate-concierge.fastdogcoding.com`                                                                     |
| `OPENROUTER_API_KEY`    | From OpenRouter dashboard                                                                                                                |
| `OPENROUTER_BASE_URL`   | `https://openrouter.ai/api/v1`                                                                                                           |
| `OPENROUTER_MODELS`     | JSON array. Defaults to `["google/gemini-3.5-flash-lite"]` when unset. Example: `["google/gemini-3.5-flash-lite","openai/gpt-4.1-mini"]` |
| `MONGODB_CONNECTION`    | Atlas connection string                                                                                                                  |
| `MONGODB_DB_NAME`       | Database name                                                                                                                            |
| `RESUME_API_KEY`        | Required. Bearer token for the resume-master `concierge` projection                                                                      |
| `RESUME_SERVICE_URL`    | Optional. Defaults to `https://resume-master-nu.vercel.app`                                                                              |
| `RESUME_CACHE_TTL_MS`   | Optional. In-memory projection cache TTL in milliseconds. Defaults to `900000` (15 minutes)                                              |
| `COOKIE_ENCRYPTION_KEY` | 32-byte hex string (generate once; keep stable across deploys)                                                                           |
| `RATE_LIMIT_WINDOW_MS`  | `300000`                                                                                                                                 |
| `RATE_LIMIT_AMOUNT`     | `20`                                                                                                                                     |
| `RATE_LIMIT_PROXY`      | `1` (Vercel is one proxy hop)                                                                                                            |
| `NODE_ENV`              | `production`                                                                                                                             |
| `LOG_LEVEL`             | `info` (optional)                                                                                                                        |

Vercel sets `VERCEL=1` automatically — the app uses this to skip file-based logging.

### Resume projection and prompt sync

Professional resume facts are loaded at runtime from the resume-master projection service. The client is vendored at `packages/resume-master` because `@fastdogcoding/resume-master` is private and is not published to npm; `package.json` depends on it with `file:./packages/resume-master`. `RESUME_SERVICE_URL` defaults to `https://resume-master-nu.vercel.app`. Warm instances reuse the projection for `RESUME_CACHE_TTL_MS` (default 15 minutes). Only `07_AI_Asst_STAR-Formatted_Responses.md` stays in the MongoDB Knowledge collection.

System instructions are versioned in [`config/instructions.md`](config/instructions.md). After that file changes, upsert it and remove legacy knowledge documents:

```bash
npm run sync:db
```

The sync upserts `{ key: 'concierge_instructions' }`, deletes Knowledge documents whose title is not the STAR file, strips any leftover `(as mentioned in the resume)` phrasing from the STAR document, and clears the Thread collection so previous system prompts do not linger for 7 days. Pass `--clear-threads` to request that thread cleanup explicitly. Pass `--keep-threads` to leave existing threads in place.

### Node.js version

This project targets **Node.js ^26.13.0** (Active LTS) via `engines` in [`package.json`](package.json). That field overrides the version selected under **Settings → Build and Deployment → Node.js Version**. Set the dashboard to **26.x** as well so project settings match the pin.

For local development, use Node 26 (e.g. `nvm install 26 && nvm use 26`), then run `node -v` before `npm start` or `npm run dev:vercel`.

### Function timeout

[`vercel.json`](vercel.json) sets `maxDuration: 300` seconds for `app.js`. With Fluid compute (enabled by default), Vercel’s default duration for Node.js functions is 300 seconds on every plan, and Hobby’s maximum is also 300 seconds. Pro and Enterprise can configure higher limits; see [Configuring Maximum Duration](https://vercel.com/docs/functions/configuring-functions/duration).

## 3. Pilot deploy and smoke test

Deploy from the Vercel dashboard or run `npx vercel deploy --prod`.

### Smoke test checklist

Use the Vercel preview URL first, then production after domain cutover.

- [ ] **Home page** loads at `/` with chat UI and styles
- [ ] **Static assets** load (`/css/style.css`, `/js/script.js`)
- [ ] **Send a message** — assistant responds with markdown content
- [ ] **Thread persistence** — refresh page; prior messages reload via `/api/thread/messages`
- [ ] **Cookie set** — `threadId` cookie is `httpOnly`, `secure`, `sameSite=strict`
- [ ] **Clear thread** — delete/clear action clears cookie and history
- [ ] **Rate limit** — rapid requests eventually return 429 on `/api/*`
- [ ] **Error handling** — invalid API requests return JSON errors, not hung requests
- [ ] **Vercel logs** — Project → Logs shows console output (no file-write errors)

### Troubleshooting

| Symptom                            | Likely cause                                                               |
| ---------------------------------- | -------------------------------------------------------------------------- |
| 504 / timeout on chat              | Function hit `maxDuration` (see Function timeout above); check Vercel logs |
| MongoDB connection error           | Atlas Network Access blocking Vercel IPs                                   |
| Missing env at startup             | Check all variables in Vercel settings                                     |
| Styles/scripts 404                 | Ensure files are under `public/` (Vercel ignores `express.static()`)       |
| Rate limit too aggressive per user | In-memory limiter is per-instance; consider Upstash or Vercel WAF later    |

## 4. Custom domain

Production URL today: `candidate-concierge.fastdogcoding.com`.

1. Vercel → Project → **Domains** → add `candidate-concierge.fastdogcoding.com`.
2. At your DNS provider, add the CNAME record Vercel provides.
3. Wait for SSL provisioning (usually minutes).
4. Update `APP_HTTP_REFERER` to the production URL if not already set.
5. Redeploy if you changed env vars.

## 5. Cutover from AWS App Runner

Run both hosts in parallel before switching DNS.

### Parallel-run period (recommended: a few days)

1. Deploy to Vercel with a preview URL; complete the smoke test checklist.
2. Add the custom domain in Vercel but **do not** change DNS yet — note the Vercel target hostname.
3. Optionally test via `/etc/hosts` or a temporary subdomain pointing to Vercel.
4. Monitor Vercel logs and Atlas connection counts during test traffic.

### DNS cutover

1. Lower DNS TTL ahead of time if your provider allows (optional, speeds rollback).
2. Update the CNAME for `candidate-concierge.fastdogcoding.com` to Vercel’s target.
3. Verify production smoke tests pass on the custom domain.
4. Keep App Runner running for 24–48 hours as rollback option.

### Decommission App Runner

After the soak period:

1. Confirm no traffic to App Runner (AWS console / access logs).
2. Delete the App Runner service.
3. Remove any App Runner–specific IAM roles, secrets, or CI/CD hooks no longer needed.
4. Update [ROADMAP.md](ROADMAP.md) — platform migration complete.

## Git branches and production

- **`develop`** is the default and integration branch (open PRs against it).
- **`main`** is production only. Vercel production deploys from `main`.
- Releases are a `develop` → `main` pull request (see [AGENTS.md](AGENTS.md)).

## Local development

| Command              | Use case                                                                  |
| -------------------- | ------------------------------------------------------------------------- |
| `npm ci`             | Install dependencies from the lockfile (Node ^26.13.0)                    |
| `npm start`          | Local Express server on port 3100 (`bin/www`)                             |
| `npm run dev:vercel` | Simulate Vercel serverless locally                                        |
| `npm test`           | Unit tests (`node --test`; no live OpenRouter, resume-master, or MongoDB) |
| `npm run lint`       | ESLint with `--max-warnings=0`                                            |
| `npm run format`     | Prettier write                                                            |
| `npm run sync:db`    | Upsert instructions and drop legacy knowledge documents                   |

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run lint`, and `npm test` on pushes and PRs to `develop` and `main`.

Local non-Vercel runs write rotating files under `logs/` (override with `LOG_DIR`) and, when `MONGODB_CONNECTION` is set, also send warn-and-above logs to MongoDB. On Vercel (`VERCEL=1`), file transports are skipped; console plus the MongoDB transport are used.
