import { cache } from './cache';
import logger, { LogCategory } from './logger';

/**
 * Enterprise Rate Limiter (Redis-backed with In-Memory LRU/TTL Fallback)
 * Protects against brute-force attacks, credential stuffing, spam submissions, and DoS.
 */

// In-Memory store fallback for environments without Redis
const memoryStore = new Map();

// Periodic cleanup of expired entries in memory store (every 5 minutes)
if (typeof setInterval !== 'undefined') {
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, record] of memoryStore.entries()) {
      if (record.expiresAt < now) {
        memoryStore.delete(key);
      }
    }
  }, 5 * 60 * 1000);
  if (cleanupInterval.unref) cleanupInterval.unref();
}

/**
 * The visitor's IP address, as the server's own proxy (nginx) saw it.
 * X-Real-IP is set by nginx and overwrites whatever the browser sent. Without it, the right-most
 * X-Forwarded-For entry is the one our proxy added. The left-most entry (and CF-Connecting-IP when
 * the site can be reached directly) is whatever the client chose to send, so a rate limit keyed on
 * it can be dodged by sending a new value on every request.
 * @param {Request|Headers|{headers: object}} req
 * @returns {string}
 */
export function getClientIp(req) {
  if (!req) return '127.0.0.1';

  let headers = null;
  if (typeof req.get === 'function' && !req.headers) headers = req; // a Headers object
  else if (req.headers) headers = typeof req.headers.get === 'function' ? req.headers : new Headers(req.headers);
  if (headers) {
    const realIp = (headers.get('x-real-ip') || '').trim();
    if (realIp) return realIp;
    const forwarded = headers.get('x-forwarded-for');
    if (forwarded) {
      const parts = forwarded.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
    }
  }

  if (req.ip) return req.ip;
  return '127.0.0.1';
}

/**
 * Rate limit a specific key (e.g. IP, email, action)
 * @param {string} key - Unique identifier to rate limit
 * @param {number} limit - Maximum number of allowed requests in the window
 * @param {number} window - Window duration in seconds (default: 60)
 * @returns {Promise<{ success: boolean, remaining: number, limit: number, resetIn: number }>}
 */
export async function rateLimit(key, limit = 10, window = 60) {
  const cacheKey = `RATELIMIT:${key}`;
  const now = Date.now();

  try {
    const current = await cache.get(cacheKey);
    
    if (current !== null && current !== undefined) {
      const count = parseInt(current, 10);
      if (count >= limit) {
        logger.warn({ category: LogCategory.SECURITY_HARDENING, key, count, limit }, "Rate limit exceeded (Redis)");
        return { success: false, remaining: 0, limit, resetIn: window };
      }
      await cache.set(cacheKey, count + 1, window);
      return { success: true, remaining: Math.max(0, limit - (count + 1)), limit, resetIn: window };
    }
    
    // If cache.get returned null (either no key yet or Redis disconnected)
    const redisAvailable = await cache.set(cacheKey, 1, window);
    if (redisAvailable) {
      return { success: true, remaining: limit - 1, limit, resetIn: window };
    }
  } catch (err) {
    logger.warn({ category: LogCategory.SECURITY_HARDENING, error: err.message }, "Redis rate limiter unavailable. Using in-memory fallback.");
  }

  // In-Memory Fallback
  const record = memoryStore.get(cacheKey);
  if (record && record.expiresAt > now) {
    if (record.count >= limit) {
      logger.warn({ category: LogCategory.SECURITY_HARDENING, key, count: record.count, limit }, "Rate limit exceeded (Memory fallback)");
      return { 
        success: false, 
        remaining: 0, 
        limit, 
        resetIn: Math.ceil((record.expiresAt - now) / 1000) 
      };
    }
    record.count += 1;
    return { 
      success: true, 
      remaining: limit - record.count, 
      limit, 
      resetIn: Math.ceil((record.expiresAt - now) / 1000) 
    };
  }

  // Create new memory record
  memoryStore.set(cacheKey, {
    count: 1,
    expiresAt: now + window * 1000
  });

  return { success: true, remaining: limit - 1, limit, resetIn: window };
}

// ─── Failed sign-in counter (per account) ──────────────────────────────────
// Counts wrong passwords for one account across all IPs; at LOGIN_LOCK_AFTER failures within
// LOGIN_LOCK_SECONDS the account refuses sign-ins until the window ends. Redis when available,
// else this process's memory (the store runs as a single pm2 process).
export const LOGIN_LOCK_AFTER = 10;
export const LOGIN_LOCK_SECONDS = 15 * 60;
const failureMemory = new Map();

async function readFailures(key) {
  try {
    const v = await cache.get(`LOGINFAIL:${key}`);
    if (v !== null && v !== undefined) return parseInt(v, 10) || 0;
  } catch { /* fall back to memory */ }
  const rec = failureMemory.get(key);
  if (!rec || rec.expiresAt < Date.now()) { failureMemory.delete(key); return 0; }
  return rec.count;
}

/** True when this account has had too many wrong passwords lately. */
export async function isLoginLocked(key) {
  return (await readFailures(key)) >= LOGIN_LOCK_AFTER;
}

export async function noteLoginFailure(key) {
  const count = (await readFailures(key)) + 1;
  let stored = false;
  try { stored = await cache.set(`LOGINFAIL:${key}`, count, LOGIN_LOCK_SECONDS); } catch { stored = false; }
  if (!stored) {
    const rec = failureMemory.get(key);
    failureMemory.set(key, { count, expiresAt: rec && rec.expiresAt > Date.now() ? rec.expiresAt : Date.now() + LOGIN_LOCK_SECONDS * 1000 });
  }
  return count;
}

export async function clearLoginFailures(key) {
  failureMemory.delete(key);
  try { await cache.del(`LOGINFAIL:${key}`); } catch { /* nothing stored */ }
}

/**
 * Plug-and-play helper for route handlers
 * @param {Request} req 
 * @param {{ limit?: number, window?: number, keyPrefix?: string, identifier?: string }} options 
 */
export async function checkRateLimit(req, options = {}) {
  const {
    limit = 10,
    window = 60,
    keyPrefix = 'ROUTE',
    identifier = null
  } = options;

  const ip = identifier || getClientIp(req);
  const key = `${keyPrefix}:${ip}`;
  
  return await rateLimit(key, limit, window);
}

export default {
  rateLimit,
  checkRateLimit,
  getClientIp
};
