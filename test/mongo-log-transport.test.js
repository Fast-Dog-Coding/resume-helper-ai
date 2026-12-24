const { afterEach, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const winston = require('winston');
const { combine, printf, timestamp } = winston.format;
const MongoLogTransport = require('../config/mongo-log-transport');

const fileLogFormat = combine(
  timestamp(),
  printf(({ level, message, timestamp: formatted }) => {
    return `${formatted} [${level}]: ${message}`;
  })
);

/**
 * In-memory stand-in for mongoose.connection. Never opens a socket.
 *
 * @param {object} [options]
 * @param {number} [options.readyState]
 * @param {object[]} [options.inserts]
 * @param {(doc: object) => Promise<void>} [options.insertOne]
 */
function createFakeConnection(options = {}) {
  const inserts = options.inserts || [];
  const connection = new EventEmitter();
  connection.readyState = options.readyState ?? 0;
  connection.db =
    options.readyState === 1
      ? {
          collection(name) {
            return {
              async insertOne(doc) {
                if (options.insertOne) {
                  await options.insertOne(doc);
                }
                inserts.push({ collection: name, doc });
                return { acknowledged: true };
              }
            };
          }
        }
      : null;
  connection.inserts = inserts;
  connection.markConnected = function markConnected() {
    connection.readyState = 1;
    connection.db = {
      collection(name) {
        return {
          async insertOne(doc) {
            if (options.insertOne) {
              await options.insertOne(doc);
            }
            inserts.push({ collection: name, doc });
            return { acknowledged: true };
          }
        };
      }
    };
    connection.emit('connected');
  };
  return connection;
}

/**
 * @param {import('../config/mongo-log-transport')} transport
 * @param {string} [level]
 */
function createLogger(transport, level = 'info') {
  return winston.createLogger({
    level,
    format: fileLogFormat,
    transports: [transport]
  });
}

/**
 * @param {winston.Logger} logger
 * @param {MongoLogTransport} transport
 */
async function closeLogger(logger, transport) {
  logger.close();
  transport.close();
}

/**
 * @param {() => boolean} predicate
 * @param {number} [timeoutMs]
 */
async function waitFor(predicate, timeoutMs = 1000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out waiting for condition');
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
}

describe('MongoLogTransport', () => {
  const stderrChunks = [];
  const originalWrite = process.stderr.write;
  let restoreStderr = () => {};

  afterEach(() => {
    restoreStderr();
    restoreStderr = () => {};
    stderrChunks.length = 0;
  });

  function captureStderr() {
    process.stderr.write = (chunk, encoding, callback) => {
      stderrChunks.push(String(chunk));
      if (typeof encoding === 'function') {
        encoding();
      } else if (typeof callback === 'function') {
        callback();
      }
      return true;
    };
    restoreStderr = () => {
      process.stderr.write = originalWrite;
    };
  }

  test('writes warn documents in the winston-mongodb shape through the given connection', async () => {
    const connection = createFakeConnection({ readyState: 1 });
    const transport = new MongoLogTransport({
      connection,
      collection: 'server_logs',
      level: 'warn'
    });
    const logger = createLogger(transport);

    logger.info('not stored');
    logger.warn('plain warning');
    await waitFor(() => connection.inserts.length === 1);
    await closeLogger(logger, transport);

    assert.equal(connection.inserts.length, 1);
    const { collection, doc } = connection.inserts[0];
    assert.equal(collection, 'server_logs');
    assert.equal(doc.timestamp instanceof Date, true);
    assert.equal(doc.level, 'warn');
    assert.equal(doc.message, 'plain warning');
    assert.equal(typeof doc.metadata.timestamp, 'string');
    assert.match(doc.metadata.timestamp, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(Object.keys(doc).sort(), ['level', 'message', 'metadata', 'timestamp']);
    assert.deepEqual(Object.keys(doc.metadata), ['timestamp']);
  });

  test('records an enumerable stack and does not repeat the error text in message', async () => {
    const connection = createFakeConnection({ readyState: 1 });
    const transport = new MongoLogTransport({
      connection,
      collection: 'server_logs',
      level: 'warn'
    });
    const logger = createLogger(transport);
    const error = new Error('boom');

    logger.error('Failed to build context', error);
    await waitFor(() => connection.inserts.length === 1);
    await closeLogger(logger, transport);

    const { doc } = connection.inserts[0];
    assert.equal(doc.message, 'Failed to build context boom');
    assert.equal(doc.message.includes('boom boom'), false);
    assert.equal(doc.message.includes(error.stack), false);
    assert.equal(doc.metadata.stack, error.stack);
    assert.equal(typeof doc.metadata.timestamp, 'string');
  });

  test('logging an Error object stores the error message and omits a non-enumerable stack', async () => {
    const connection = createFakeConnection({ readyState: 1 });
    const transport = new MongoLogTransport({
      connection,
      collection: 'server_logs',
      level: 'warn'
    });
    const logger = createLogger(transport);
    const error = new Error('boom');

    logger.error(error);
    await waitFor(() => connection.inserts.length === 1);
    await closeLogger(logger, transport);

    const { doc } = connection.inserts[0];
    assert.equal(doc.message, 'boom');
    assert.equal(doc.metadata.stack, undefined);
    assert.equal(typeof doc.metadata.timestamp, 'string');
  });

  test('queues logs until the fake connection is ready, then flushes them', async () => {
    const connection = createFakeConnection({ readyState: 0 });
    const transport = new MongoLogTransport({
      connection,
      collection: 'server_logs',
      level: 'warn'
    });
    const logger = createLogger(transport);

    logger.warn('queued before connect');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(connection.inserts.length, 0);

    connection.markConnected();
    await waitFor(() => connection.inserts.length === 1);
    await closeLogger(logger, transport);

    assert.equal(connection.inserts[0].doc.message, 'queued before connect');
    assert.equal(connection.inserts[0].collection, 'server_logs');
  });

  test('caps the queue and keeps the newest logs', async () => {
    captureStderr();
    const connection = createFakeConnection({ readyState: 0 });
    const transport = new MongoLogTransport({
      connection,
      collection: 'server_logs',
      level: 'warn',
      queueLimit: 2
    });
    const logger = createLogger(transport);

    logger.warn('first');
    logger.warn('second');
    logger.warn('third');
    await new Promise((resolve) => setImmediate(resolve));
    connection.markConnected();
    await waitFor(() => connection.inserts.length === 2);
    await closeLogger(logger, transport);

    assert.deepEqual(
      connection.inserts.map((entry) => entry.doc.message),
      ['second', 'third']
    );
    assert.equal(
      stderrChunks.some((line) => line.includes('Mongo log queue is full')),
      true
    );
  });

  test('reports insert failures without throwing', async () => {
    captureStderr();
    const connection = createFakeConnection({
      readyState: 1,
      insertOne: async () => {
        throw new Error('insert failed');
      }
    });
    const transport = new MongoLogTransport({
      connection,
      collection: 'server_logs',
      level: 'warn'
    });
    const logger = createLogger(transport);

    logger.error('still running');
    await waitFor(() =>
      stderrChunks.some((line) => line.includes('Failed to write log to MongoDB'))
    );
    await closeLogger(logger, transport);

    assert.equal(
      stderrChunks.some((line) => line.includes('insert failed')),
      true
    );
  });
});
