// Basic in-memory rate-limiter placeholder for sensitive endpoints
// (login, password reset, document upload, QR scan).
// Note: serverless isolates do not share memory; replace with persistent
// or edge rate limiting before production launch (Stage 11).

const buckets = new Map();

export function checkRateLimit(key, { maxRequests = 30, windowMs = 60_000 } = {}) {
  const now = Date.now();
  const entry = buckets.get(key);

  if (!entry || now > entry.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: maxRequests - 1 };
  }

  entry.count += 1;
  if (entry.count > maxRequests) {
    return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }

  return { allowed: true, remaining: maxRequests - entry.count };
}
