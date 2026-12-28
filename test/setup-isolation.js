const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** Live service credentials and endpoints. Tests must not inherit these. */
const LIVE_ENV_KEYS = [
  'OPENROUTER_API_KEY',
  'OPENROUTER_BASE_URL',
  'OPENAI_API_KEY',
  'RESUME_API_KEY',
  'RESUME_SERVICE_URL',
  'MONGODB_CONNECTION',
  'MONGODB_DB_NAME',
  'COOKIE_ENCRYPTION_KEY'
];

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'concierge-test-logs-'));

process.env.NODE_ENV = 'test';
process.env.LOG_DIR = logDir;
// Missing on purpose. dotenv reads this path instead of a developer .env,
// including when a suite sets NODE_ENV=production before requiring app.js.
process.env.DOTENV_CONFIG_PATH = path.join(logDir, 'dotenv-does-not-exist');

for (const key of LIVE_ENV_KEYS) {
  delete process.env[key];
}

function requestHost(input) {
  const raw =
    typeof input === 'string' || input instanceof URL
      ? input
      : input && typeof input.url === 'string'
        ? input.url
        : null;
  if (raw === null) {
    return null;
  }
  return new URL(raw).hostname;
}

const realFetch = global.fetch.bind(global);

global.fetch = async function isolatedFetch(input, init) {
  let host;
  try {
    host = requestHost(input);
  } catch (error) {
    throw new Error(
      `Test isolation blocked a network request with an unreadable URL (${error.message}).`,
      { cause: error }
    );
  }
  if (!LOCAL_HOSTS.has(host)) {
    const target = host || '(no host)';
    throw new Error(
      `Test isolation blocked a network request to ${target}. ` +
        'Tests may only call localhost, 127.0.0.1, or ::1, or replace global.fetch.'
    );
  }
  return realFetch(input, init);
};

process.on('exit', () => {
  fs.rmSync(logDir, { recursive: true, force: true });
});

module.exports = { LIVE_ENV_KEYS };
