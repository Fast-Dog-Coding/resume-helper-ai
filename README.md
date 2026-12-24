# Candidate Concierge

Ask an AI about Grant's skills and work experience.

## Overview

The Candidate Concierge is a simple web application that allows users to query an AI about Grant Lindsay's resume and work experience. The concierge uses an AI (LLM) and displays the responses in a chat-like interface.

## Purpose

This application was built to showcase Grant's skills in using emerging technologies, such as AI, and to demonstrate his ability to create interactive, full-stack web applications.

## How to Use

[Try it for yourself](https://candidate-concierge.fastdogcoding.com/).

## How to Run Your Own Version

1. Clone the repository to your local machine.
2. Use **Node.js ^26.13.0** (see `.nvmrc` / `package.json` `engines`).
3. Navigate to the project directory.
4. Install dependencies by running `npm ci`.
5. Create an `.env` file in the project root. See `.env.sample` for a template and the [Required Environment Variables](#required-environment-variables) section below. \
   You will need an [OpenRouter](https://openrouter.ai/) developer account and a MongoDB cluster.
6. Start the application by running `npm start`.
7. Open your web browser and navigate to `http://localhost:3100` to access the chatbot interface.

### Required Environment Variables

The app validates required variables at startup and will exit if any are missing.

| Variable                | Purpose                                                                                                                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_TITLE`             | Application name sent to OpenRouter                                                                                                                                                 |
| `APP_HTTP_REFERER`      | HTTP referer sent to OpenRouter                                                                                                                                                     |
| `OPENROUTER_API_KEY`    | OpenRouter API key                                                                                                                                                                  |
| `OPENROUTER_BASE_URL`   | OpenRouter API base URL                                                                                                                                                             |
| `OPENROUTER_MODELS`     | JSON array of model IDs. Defaults to `["google/gemini-3.5-flash-lite"]` when unset (e.g. `["google/gemini-3.5-flash-lite","openai/gpt-4.1-mini"]`). An invalid value stops startup. |
| `MONGODB_CONNECTION`    | MongoDB connection string                                                                                                                                                           |
| `MONGODB_DB_NAME`       | MongoDB database name                                                                                                                                                               |
| `RESUME_API_KEY`        | Bearer token for the resume-master projection (`concierge` client policy)                                                                                                           |
| `COOKIE_ENCRYPTION_KEY` | 32-byte hex string for encrypting thread cookies                                                                                                                                    |
| `RATE_LIMIT_WINDOW_MS`  | Rate limit window in milliseconds                                                                                                                                                   |
| `RATE_LIMIT_AMOUNT`     | Max requests per window per IP                                                                                                                                                      |
| `RATE_LIMIT_PROXY`      | Number of proxies between user and server                                                                                                                                           |

Optional: `LOG_LEVEL` (default `info`) \
`LOG_DIR` (default `logs/`) \
`PORT` (default `3100`) \
`NODE_ENV`.

Optional resume-projection overrides:

| Variable              | Purpose                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `RESUME_SERVICE_URL`  | Projection service origin. Defaults to `https://resume-master-nu.vercel.app`                 |
| `RESUME_CACHE_TTL_MS` | In-memory TTL for the projected resume on a warm instance. Defaults to `900000` (15 minutes) |

The Node client is vendored at `packages/resume-master` (`@fastdogcoding/resume-master`) so Vercel can install it without a private npm registry. After editing `config/instructions.md`, run `npm run sync:db` to upsert `concierge_instructions`, delete legacy Knowledge documents other than the STAR file, and clear cached chat threads.

## Deployment

This app runs on [Vercel](https://vercel.com) as an Express serverless function. See [DEPLOYMENT.md](DEPLOYMENT.md) for setup, environment variables, smoke tests, and cutover from AWS App Runner.

Git: **`develop`** is the default/integration branch; **`main`** is production (Vercel production deploys from `main`). See [AGENTS.md](AGENTS.md).

For Fast Dog Coding’s default hosting choices across projects, see [HOSTING.md](HOSTING.md).

### Local development

| Command              | Description                                                                            |
| -------------------- | -------------------------------------------------------------------------------------- |
| `npm ci`             | Install dependencies from the lockfile (Node ^26.13.0)                                 |
| `npm start`          | Express server on port 3100                                                            |
| `npm run dev:vercel` | Simulate Vercel serverless locally (`npx vercel dev`; run `npx vercel login` once)     |
| `npm test`           | Unit tests (`node --test`; mocked HTTP; no live OpenRouter, resume-master, or MongoDB) |
| `npm run lint`       | ESLint with `--max-warnings=0`                                                         |
| `npm run format`     | Prettier write                                                                         |
| `npm run sync:db`    | Upsert instructions and drop legacy knowledge documents                                |

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run lint`, and `npm test` on pushes and PRs to `develop` and `main`.

## Technologies Used

- **Frontend:** HTML, CSS, JavaScript, and [marked.js](https://marked.js.org/) for Markdown rendering
- **Views:** [EJS](https://ejs.co/) templates served by [Express](https://expressjs.com/)
- **Backend:** Node.js with Express
- **Database:** MongoDB via [Mongoose](https://mongoosejs.com/) for threads, the STAR knowledge document, config, and logs
- **Resume data:** [@fastdogcoding/resume-master](packages/resume-master) projection client (vendored)
- **LLM:** [OpenRouter API](https://openrouter.ai/) chat completions via the [`openai`](https://github.com/openai/openai-node) 7.x SDK (`chat.completions`, non-streaming). The browser still receives `{ messages: [{ role, content }] }`
- **Security:** [Helmet](https://helmetjs.github.io/) (CSP), [express-rate-limit](https://github.com/express-rate-limit/express-rate-limit), AES-256 encrypted session cookies
- **Logging:** [Winston](https://github.com/winstonjs/winston) with daily rotating files (local) or console + MongoDB (Vercel)
- **API client:** Fetch API for frontend requests to the backend

## Features

- Chat interface with conversation history persisted per browser session
- Resume projection (JSON) and the STAR interview document injected into the system prompt
- Markdown-formatted assistant responses
- Shift+Enter for new lines, Enter to send
- Rotating "dad joke" progress messages while the assistant is thinking
- Rate limiting, content security policy, and encrypted thread cookies
- Automatic thread expiration after 7 days

## Future Improvements

See [ROADMAP.md](ROADMAP.md) for the full list. Highlights include:

- Expanding the knowledge base (courses, dates, content descriptions)
- Broader test coverage beyond the existing `npm test` suite (see ROADMAP.md)
- Expanded error handling and documentation

## Feedback

If you have any feedback or suggestions for improvement, please feel free to reach out to the author, Grant Lindsay, at [grant@fastdogcoding.com](mailto:grant@fastdogcoding.com).

Copyright © 2024–2026 Fast Dog Coding, LLC.
