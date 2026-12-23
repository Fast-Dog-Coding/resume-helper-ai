const util = require('node:util');
const Transport = require('winston-transport');
const mongoose = require('mongoose');

const DEFAULT_COLLECTION = 'server_logs';
const DEFAULT_QUEUE_LIMIT = 1000;
const CONNECTED = 1;

/**
 * Reports a transport problem without throwing, so a failed insert cannot
 * crash the process. Uses stderr because `no-console` is an error.
 *
 * @param {string} message
 * @param {unknown} [error]
 */
function reportTransportProblem(message, error) {
  const detail =
    error && typeof error === 'object' && 'message' in error && error.message
      ? String(error.message)
      : error
        ? String(error)
        : '';
  process.stderr.write(detail ? `${message}: ${detail}\n` : `${message}\n`);
}

/**
 * @param {unknown} node
 * @returns {boolean}
 */
function isObjectId(node) {
  return Boolean(
    node &&
    typeof node === 'object' &&
    (node._bsontype === 'ObjectId' || node._bsontype === 'ObjectID')
  );
}

/**
 * Clones metadata the way winston-mongodb stored it: circular values become
 * '[Circular]', Error instances become `{ message, name, stack }`, and `.` /
 * `$` in keys are rewritten so MongoDB can store them.
 *
 * @param {unknown} node
 * @param {object[]} [parents]
 * @returns {unknown}
 */
function cloneMeta(node, parents) {
  if (
    !((node !== null && typeof node === 'object') || typeof node === 'function') ||
    isObjectId(node) ||
    Buffer.isBuffer(node)
  ) {
    return node;
  }

  if (node instanceof Date) {
    return new Date(node.getTime());
  }

  let copy = Array.isArray(node) ? [] : {};
  if (node instanceof Error) {
    copy = { message: node.message, name: node.name, stack: node.stack };
  }

  const seen = parents || [];
  seen.push(node);

  for (const key in node) {
    if (!Object.prototype.hasOwnProperty.call(node, key)) {
      continue;
    }
    const value = node[key];
    let newKey = key;
    if (newKey.includes('.') || newKey.includes('$')) {
      newKey = newKey.replace(/\./g, '[dot]').replace(/\$/g, '[$]');
    }
    if ((value !== null && typeof value === 'object') || typeof value === 'function') {
      copy[newKey] = seen.indexOf(value) === -1 ? cloneMeta(value, seen) : '[Circular]';
    } else {
      copy[newKey] = value;
    }
  }

  seen.pop();
  return copy;
}

/**
 * Builds the `server_logs` document winston-mongodb wrote.
 *
 * `message` is `info.message` (Winston already interpolates a trailing Error).
 * Remaining enumerable fields, including the formatted `timestamp` string and
 * an enumerable `stack`, go under `metadata`. Non-enumerable Error stacks stay
 * off the document, matching winston-mongodb's `{ level, message, ...meta }`.
 *
 * @param {object} info
 * @returns {{ timestamp: Date, level: string, message: string, metadata?: object }}
 */
function buildLogDocument(info) {
  const entry = {
    timestamp: new Date(),
    level: info.level,
    message: util.format(info.message, ...(info.splat || []))
  };
  const { level: _level, message: _message, ...meta } = info;
  const metadata = cloneMeta(meta);
  if (metadata && typeof metadata === 'object' && Object.keys(metadata).length > 0) {
    entry.metadata = metadata;
  }
  return entry;
}

/**
 * Winston transport that inserts log documents through an existing mongoose
 * connection. Does not open a MongoClient of its own.
 */
class MongoLogTransport extends Transport {
  /**
   * @param {object} [options]
   * @param {string} [options.level]
   * @param {string} [options.collection]
   * @param {number} [options.queueLimit]
   * @param {import('mongoose').Connection} [options.connection]
   */
  constructor(options = {}) {
    super(options);
    this.name = options.name || 'mongodb';
    this.collectionName = options.collection || DEFAULT_COLLECTION;
    this.queueLimit =
      Number.isInteger(options.queueLimit) && options.queueLimit > 0
        ? options.queueLimit
        : DEFAULT_QUEUE_LIMIT;
    this.connection = options.connection || mongoose.connection;
    this.queue = [];
    this.writing = Promise.resolve();
    this.closed = false;

    this.handleConnectionReady = () => {
      this.flushQueue();
    };
    this.connection.on('connected', this.handleConnectionReady);
    this.connection.on('open', this.handleConnectionReady);
    this.connection.on('reconnected', this.handleConnectionReady);

    if (this.isReady()) {
      this.flushQueue();
    }
  }

  /**
   * @returns {boolean}
   */
  isReady() {
    return Boolean(
      this.connection && this.connection.readyState === CONNECTED && this.connection.db
    );
  }

  /**
   * @param {object} item
   */
  enqueue(item) {
    if (this.queue.length >= this.queueLimit) {
      const dropped = this.queue.shift();
      reportTransportProblem(
        `Mongo log queue is full (${this.queueLimit}); dropped the oldest queued log`
      );
      dropped.callback();
    }
    this.queue.push(item);
  }

  /**
   * Inserts one document. Failures are reported and swallowed.
   *
   * @param {object} entry
   * @returns {Promise<void>}
   */
  async insert(entry) {
    try {
      await this.connection.db.collection(this.collectionName).insertOne(entry);
    } catch (error) {
      reportTransportProblem('Failed to write log to MongoDB', error);
    }
  }

  /**
   * Writes queued documents in order once the mongoose connection is ready.
   *
   * @returns {Promise<void>}
   */
  flushQueue() {
    this.writing = this.writing.then(
      async () => {
        while (!this.closed && this.queue.length > 0 && this.isReady()) {
          const item = this.queue.shift();
          await this.insert(item.entry);
          item.callback();
        }
      },
      async () => {
        while (!this.closed && this.queue.length > 0 && this.isReady()) {
          const item = this.queue.shift();
          await this.insert(item.entry);
          item.callback();
        }
      }
    );
    return this.writing;
  }

  /**
   * @param {object} info
   * @param {() => void} callback
   */
  log(info, callback) {
    const done = typeof callback === 'function' ? callback : () => {};

    if (this.closed) {
      done();
      return;
    }

    const item = { entry: buildLogDocument(info), callback: done };

    if (!this.isReady()) {
      this.enqueue(item);
      done();
      item.callback = () => {};
      return;
    }

    this.enqueue(item);
    this.flushQueue();
  }

  /**
   * Detach connection listeners. The mongoose connection stays open.
   */
  close() {
    this.closed = true;
    this.connection.removeListener('connected', this.handleConnectionReady);
    this.connection.removeListener('open', this.handleConnectionReady);
    this.connection.removeListener('reconnected', this.handleConnectionReady);
  }
}

module.exports = MongoLogTransport;
