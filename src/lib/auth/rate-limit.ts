const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS_PER_IP_ID = 10;
const MAX_FAILED_ATTEMPTS_PER_ID = 15;
const MAX_STORE_ENTRIES = 5000;

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const globalForRateLimit = globalThis as unknown as {
  __registrarDocsLoginAttempts?: Map<string, RateLimitEntry>;
};

function getStore(): Map<string, RateLimitEntry> {
  if (!globalForRateLimit.__registrarDocsLoginAttempts) {
    globalForRateLimit.__registrarDocsLoginAttempts = new Map();
  }
  return globalForRateLimit.__registrarDocsLoginAttempts;
}

function pruneExpired(store: Map<string, RateLimitEntry>, now: number): void {
  if (store.size < MAX_STORE_ENTRIES) return;
  for (const [k, v] of store.entries()) {
    if (v.resetAt <= now) store.delete(k);
  }
}

function makeIpIdKey(ip: string, identifier: string): string {
  return `ip::${ip}::${identifier.trim().toLowerCase()}`;
}

function makeIdentifierKey(identifier: string): string {
  return `id::${identifier.trim().toLowerCase()}`;
}

/**
 * Extracts a client IP while avoiding blind trust in client-spoofable leftmost
 * `X-Forwarded-For` values. Prefers platform-verified proxy headers
 * (`x-vercel-forwarded-for`, `cf-connecting-ip`), then the rightmost proxy-appended
 * `x-forwarded-for` entry.
 */
export function extractTrustedClientIp(request: Request): string {
  const vercelIp = request.headers.get("x-vercel-forwarded-for")?.trim();
  if (vercelIp) return vercelIp.split(",")[0]?.trim() || "unknown";

  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }

  return "local";
}

function checkBucket(
  store: Map<string, RateLimitEntry>,
  key: string,
  maxAttempts: number,
  now: number
): { allowed: boolean; retryAfterSeconds: number } {
  const entry = store.get(key);
  if (!entry || entry.resetAt <= now) {
    if (entry) store.delete(key);
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (entry.count >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

function incrementBucket(
  store: Map<string, RateLimitEntry>,
  key: string,
  now: number
): void {
  const entry = store.get(key);
  if (!entry || entry.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

/**
 * Dual-key login rate limiter (per IP+identifier AND per identifier alone).
 * Checking the identifier bucket independently ensures rotating/spoofing
 * forwarded IP headers cannot bypass brute-force protection.
 *
 * Note: In-memory storage is per-instance on serverless platforms (e.g. Vercel).
 * For strict cross-instance enforcement in high-traffic production, back this
 * interface with Upstash Redis or a database rate-limit table.
 */
export function checkLoginRateLimit(
  ip: string,
  identifier: string
): { allowed: boolean; retryAfterSeconds: number } {
  const store = getStore();
  const now = Date.now();
  pruneExpired(store, now);

  const ipIdCheck = checkBucket(
    store,
    makeIpIdKey(ip, identifier),
    MAX_FAILED_ATTEMPTS_PER_IP_ID,
    now
  );
  if (!ipIdCheck.allowed) return ipIdCheck;

  return checkBucket(
    store,
    makeIdentifierKey(identifier),
    MAX_FAILED_ATTEMPTS_PER_ID,
    now
  );
}

export function recordFailedLoginAttempt(ip: string, identifier: string): void {
  const store = getStore();
  const now = Date.now();
  pruneExpired(store, now);
  incrementBucket(store, makeIpIdKey(ip, identifier), now);
  incrementBucket(store, makeIdentifierKey(identifier), now);
}

export function clearFailedLoginAttempts(ip: string, identifier: string): void {
  const store = getStore();
  store.delete(makeIpIdKey(ip, identifier));
  store.delete(makeIdentifierKey(identifier));
}
