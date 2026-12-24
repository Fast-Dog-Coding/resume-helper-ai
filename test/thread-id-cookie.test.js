const { after, afterEach, before, beforeEach, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const express = require('express');
const cookieParser = require('cookie-parser');

process.env.COOKIE_ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
process.env.OPENROUTER_MODELS = '["fixture/model"]';
process.env.OPENROUTER_API_KEY = 'sk-test-northwater-fixture';
process.env.OPENROUTER_BASE_URL = 'https://openrouter.example/api/v1';
process.env.RESUME_API_KEY = 'resume-test-key';
process.env.RESUME_SERVICE_URL = 'https://resume.example.test';
process.env.NODE_ENV = 'test';
delete process.env.MONGODB_CONNECTION;

const COOKIE_KEY = Buffer.from(process.env.COOKIE_ENCRYPTION_KEY, 'hex');
const SYSTEM_PROMPT = 'You are Rio, the concierge for a fictional candidate.';
const ASSISTANT_TEXT = 'Northwater shipped Harbor Notes.';
const EXISTING_THREAD_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const EXISTING_USER_MESSAGE = 'What did Northwater ship?';
const EXISTING_ASSISTANT_MESSAGE = 'Harbor Notes, a fictional notes app.';

/**
 * @type {(url: string, init?: RequestInit) => Promise<Response>}
 */
let respond = async (url) => {
  throw new Error(`chat fetch responder was not set for ${String(url)}`);
};

// The chat client is constructed when the route module loads, so the mock
// fetch has to be installed first.
global.fetch = async (url, init) => respond(String(url), init);

const api = require('../routes/api');
const logger = require('../config/logger');
const Thread = require('../models/Thread');
const Config = require('../models/Config');
const Knowledge = require('../models/Knowledge');
const { clearResumeCache } = require('../config/context');

function encryptThreadId(threadId) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', COOKIE_KEY, iv);
  let encrypted = cipher.update(threadId, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return `${iv.toString('hex')}:${encrypted}`;
}

function decryptThreadId(encryptedId) {
  const parts = encryptedId.split(':');
  const iv = Buffer.from(parts[0], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-cbc', COOKIE_KEY, iv);
  let decrypted = decipher.update(parts[1], 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

function cookieValue(setCookieHeader) {
  const headers = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const match = headers.find(
    (header) => typeof header === 'string' && header.startsWith('threadId=')
  );
  if (!match) {
    return undefined;
  }
  return decodeURIComponent(match.slice('threadId='.length).split(';')[0]);
}

function postAsk(baseUrl, { content, cookie } = {}) {
  const payload = JSON.stringify({ content });
  const url = new URL('/api/ask-assistant', baseUrl);

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          ...(cookie ? { cookie } : {})
        }
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json;
          try {
            json = JSON.parse(raw);
          } catch {
            json = undefined;
          }
          resolve({
            status: res.statusCode,
            headers: res.headers,
            raw,
            json
          });
        });
      }
    );
    req.on('error', reject);
    req.end(payload);
  });
}

function cloneMessages(messages) {
  return messages.map((message) => ({ role: message.role, content: message.content }));
}

describe('POST /api/ask-assistant thread cookies', { concurrency: false }, () => {
  /** @type {http.Server} */
  let server;
  let baseUrl;
  const originalFetch = global.fetch;
  const originalSave = Thread.prototype.save;
  /** @type {Map<string, { threadId: string, messages: Array<{ role: string, content: string }> }>} */
  let store;
  /** @type {Array<object>} */
  let findQueries;
  /** @type {string[]} */
  let savedThreadIds;

  function threadFromStore(threadId) {
    const stored = store.get(threadId);
    if (!stored) {
      return null;
    }

    return {
      threadId: stored.threadId,
      messages: cloneMessages(stored.messages),
      async save() {
        savedThreadIds.push(this.threadId);
        store.set(this.threadId, {
          threadId: this.threadId,
          messages: cloneMessages(this.messages)
        });
      }
    };
  }

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api', api);
    server = http.createServer(app);
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    store = new Map();
    findQueries = [];
    savedThreadIds = [];
    clearResumeCache();

    Thread.findOne = async (query) => {
      findQueries.push(query);
      // Mongoose drops undefined values, so { threadId: undefined } becomes {}.
      if (!query || query.threadId === undefined) {
        const first = store.values().next().value;
        return first ? threadFromStore(first.threadId) : null;
      }
      return threadFromStore(query.threadId);
    };

    Thread.prototype.save = async function saveThread() {
      savedThreadIds.push(this.threadId);
      store.set(this.threadId, {
        threadId: this.threadId,
        messages: cloneMessages(this.messages)
      });
    };

    Config.findOne = () => ({
      exec: async () => ({
        key: 'concierge_instructions',
        value: SYSTEM_PROMPT
      })
    });
    Knowledge.findOne = () => ({
      exec: async () => null
    });

    global.fetch = async (url, init) => respond(String(url), init);
    respond = async (url) => {
      if (url === 'https://resume.example.test/v1/resume') {
        return new Response(JSON.stringify({ basics: { name: 'Alex Morgan' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url === 'https://openrouter.example/api/v1/chat/completions') {
        return new Response(
          JSON.stringify({
            id: 'chatcmpl-fixture',
            object: 'chat.completion',
            created: 1700000000,
            model: 'fixture/model',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: ASSISTANT_TEXT },
                finish_reason: 'stop'
              }
            ]
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        );
      }
      throw new Error(`Unexpected fetch to ${url}`);
    };
  });

  afterEach(() => {
    delete Thread.findOne;
    delete Config.findOne;
    delete Knowledge.findOne;
    Thread.prototype.save = originalSave;
    clearResumeCache();
    respond = async (url) => {
      throw new Error(`chat fetch responder was not set for ${url}`);
    };
  });

  after(async () => {
    global.fetch = originalFetch;
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    logger.close();
  });

  test('continues the same thread when the cookie is valid', async () => {
    store.set(EXISTING_THREAD_ID, {
      threadId: EXISTING_THREAD_ID,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: EXISTING_USER_MESSAGE },
        { role: 'assistant', content: EXISTING_ASSISTANT_MESSAGE }
      ]
    });

    const response = await postAsk(baseUrl, {
      content: 'Who led it?',
      cookie: `threadId=${encryptThreadId(EXISTING_THREAD_ID)}`
    });

    assert.equal(response.status, 200, response.raw);
    assert.deepEqual(findQueries, [{ threadId: EXISTING_THREAD_ID }]);
    assert.deepEqual(savedThreadIds, [EXISTING_THREAD_ID]);
    assert.equal(store.size, 1);
    assert.deepEqual(response.json, {
      messages: [
        { role: 'user', content: EXISTING_USER_MESSAGE },
        { role: 'assistant', content: EXISTING_ASSISTANT_MESSAGE },
        { role: 'user', content: 'Who led it?' },
        { role: 'assistant', content: ASSISTANT_TEXT }
      ]
    });
    assert.equal(cookieValue(response.headers['set-cookie']), undefined);
  });

  test('starts a new thread when the cookie cannot be decrypted', async () => {
    store.set(EXISTING_THREAD_ID, {
      threadId: EXISTING_THREAD_ID,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: EXISTING_USER_MESSAGE },
        { role: 'assistant', content: EXISTING_ASSISTANT_MESSAGE }
      ]
    });
    const originalMessages = cloneMessages(store.get(EXISTING_THREAD_ID).messages);

    const response = await postAsk(baseUrl, {
      content: 'Hello from a rotated cookie',
      cookie: 'threadId=not-a-valid-encrypted-cookie'
    });

    assert.equal(response.status, 200, response.raw);
    assert.equal(
      findQueries.some((query) => !query || query.threadId === undefined),
      false
    );
    assert.equal(
      findQueries.some((query) => query.threadId === EXISTING_THREAD_ID),
      false
    );
    assert.equal(savedThreadIds.includes(EXISTING_THREAD_ID), false);
    assert.deepEqual(store.get(EXISTING_THREAD_ID).messages, originalMessages);
    assert.equal(store.size, 2);

    const newThreadId = [...store.keys()].find((threadId) => threadId !== EXISTING_THREAD_ID);
    assert.equal(typeof newThreadId, 'string');
    assert.notEqual(newThreadId, EXISTING_THREAD_ID);
    assert.deepEqual(findQueries, [{ threadId: newThreadId }]);
    assert.deepEqual(savedThreadIds, [newThreadId]);
    assert.deepEqual(response.json, {
      messages: [
        { role: 'user', content: 'Hello from a rotated cookie' },
        { role: 'assistant', content: ASSISTANT_TEXT }
      ]
    });
    assert.equal(JSON.stringify(response.json).includes(EXISTING_USER_MESSAGE), false);

    const issuedCookie = cookieValue(response.headers['set-cookie']);
    assert.equal(typeof issuedCookie, 'string');
    assert.equal(decryptThreadId(issuedCookie), newThreadId);

    const followUp = await postAsk(baseUrl, {
      content: 'Continue this new thread',
      cookie: `threadId=${issuedCookie}`
    });

    assert.equal(followUp.status, 200);
    assert.deepEqual(followUp.json.messages, [
      { role: 'user', content: 'Hello from a rotated cookie' },
      { role: 'assistant', content: ASSISTANT_TEXT },
      { role: 'user', content: 'Continue this new thread' },
      { role: 'assistant', content: ASSISTANT_TEXT }
    ]);
    assert.deepEqual(store.get(EXISTING_THREAD_ID).messages, originalMessages);
  });
});
