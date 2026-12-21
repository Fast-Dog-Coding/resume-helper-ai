const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const { LIVE_ENV_KEYS } = require('./setup-isolation');

const preload = path.join(__dirname, 'setup-isolation.js');

test('preload scrubs live env, sets a temp LOG_DIR, and blocks external fetch', () => {
  const inherited = {
    OPENROUTER_API_KEY: 'live-dummy',
    OPENROUTER_BASE_URL: 'https://openrouter.ai/api/v1',
    OPENAI_API_KEY: 'live-dummy',
    RESUME_API_KEY: 'live-dummy',
    RESUME_SERVICE_URL: 'https://resume-master-nu.vercel.app',
    MONGODB_CONNECTION: 'mongodb://from-shell.invalid:27017/from-shell',
    MONGODB_DB_NAME: 'from-shell',
    COOKIE_ENCRYPTION_KEY: 'live-dummy'
  };

  const child = spawnSync(
    process.execPath,
    [
      '--require',
      preload,
      '-e',
      `
      const fs = require('node:fs');
      const os = require('node:os');
      const keys = ${JSON.stringify(LIVE_ENV_KEYS)};
      const scrubbed = {};
      for (const key of keys) scrubbed[key] = process.env[key] === undefined;
      const logDir = process.env.LOG_DIR || '';
      Promise.all([
        global.fetch('https://openrouter.ai/api/v1/models').then(
          () => ({ blocked: false, message: '' }),
          (error) => ({ blocked: true, message: error.message })
        ),
        global.fetch('http://127.0.0.1:9/').then(
          () => ({ localBlocked: false, message: '' }),
          (error) => ({ localBlocked: false, message: error.message })
        )
      ]).then(([external, local]) => {
        console.log(JSON.stringify({
          nodeEnv: process.env.NODE_ENV,
          scrubbed,
          logDir,
          logDirInTmp: logDir.startsWith(os.tmpdir()),
          logDirExists: fs.existsSync(logDir),
          dotenvPath: process.env.DOTENV_CONFIG_PATH,
          external,
          local
        }));
      });
    `
    ],
    {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        ...inherited
      }
    }
  );

  assert.equal(child.status, 0, child.stderr);
  const report = JSON.parse(child.stdout);
  assert.equal(report.nodeEnv, 'test');
  for (const key of LIVE_ENV_KEYS) {
    assert.equal(report.scrubbed[key], true, key);
  }
  assert.equal(report.logDirInTmp, true);
  assert.equal(report.logDirExists, true);
  assert.equal(report.logDir.includes(`${path.sep}logs`), false);
  assert.equal(report.dotenvPath.startsWith(report.logDir), true);
  assert.equal(report.external.blocked, true);
  assert.match(report.external.message, /blocked a network request to openrouter\.ai/);
  assert.equal(report.local.localBlocked, false);
  assert.equal(report.local.message.includes('blocked a network request'), false);
});
