const crypto = require('crypto');
const logger = require('../config/logger');

// Encryption and decryption functions
const algorithm = 'aes-256-cbc';
const key = Buffer.from(process.env.COOKIE_ENCRYPTION_KEY, 'hex'); // Enforced via validateEnv

/**
 * Decrypts text encrypted with the encrypt function.
 *
 * @param {string} text - The encrypted text to decrypt.
 * @returns {string} The decrypted text.
 */
function decrypt(text) {
  const parts = text.split(':');
  const iv = Buffer.from(parts[0], 'hex');
  const encryptedText = parts[1];
  const decipher = crypto.createDecipheriv(algorithm, key, iv);
  let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

/**
 * Encrypts text using a random initialization vector.
 *
 * @param {string} text - The text to encrypt.
 * @returns {string} The encrypted text with the initialization vector prepended.
 */
function encrypt(text) {
  const iv = crypto.randomBytes(16); // Generate a random initialization vector
  const cipher = crypto.createCipheriv(algorithm, key, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  return iv.toString('hex') + ':' + encrypted;
}

/**
 * Middleware to retrieve the threadId from a cookie, decrypt it, and attach it to the request object.
 *
 * @param {import('express').Request} req - The request object.
 * @param {import('express').Response} res - The response object.
 * @param {import('express').NextFunction} next - The next middleware function in the stack.
 */
function getThreadId(req, res, next) {
  logger.debug('inside getThreadId()');
  const encryptedId = req.cookies.threadId; // Retrieve the encrypted threadId from the cookie

  try {
    if (encryptedId) {
      logger.debug(`encryptedId: ${encryptedId}`);
      const threadId = decrypt(encryptedId);
      if (typeof threadId !== 'string' || threadId.length === 0) {
        throw new Error('Decrypted thread cookie was empty.');
      }
      req.threadId = threadId;
    } else {
      req.threadId = crypto.randomUUID();
    }
  } catch (error) {
    // A missing, rotated, or corrupt cookie must not leave threadId unset.
    // Callers that query Mongo with an undefined id would otherwise match {}.
    logger.error(JSON.stringify(error, null, 2));
    req.threadId = crypto.randomUUID();
  }

  logger.debug(`threadId: ${req.threadId}`);
  next();
}

function cookieHoldsThreadId(encryptedId, threadId) {
  if (!encryptedId || !threadId) {
    return false;
  }

  try {
    return decrypt(encryptedId) === threadId;
  } catch {
    return false;
  }
}

/**
 * Middleware to encrypt the threadId and set it in a cookie.
 *
 * @param {import('express').Request} req - The request object.
 * @param {import('express').Response} res - The response object.
 * @param {import('express').NextFunction} next - The next middleware function in the stack.
 */
function setThreadId(req, res, next) {
  // Write a cookie for a first visit, and replace one that cannot be read.
  if (req.threadId && !cookieHoldsThreadId(req.cookies.threadId, req.threadId)) {
    const expirationDate = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7);
    const encryptedId = encrypt(req.threadId);

    res.cookie('threadId', encryptedId, {
      expires: expirationDate,
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production'
    });
  }
  next();
}

module.exports = { getThreadId, setThreadId };
