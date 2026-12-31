// Constant opaque QR token helper.
// Tokens contain zero personal data (no names, phones, Student IDs, or Drive links).
// Only the SHA-256 hash (with server pepper) is stored in PostgreSQL.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function generateOpaqueQrToken() {
  // 256 bits of cryptographic entropy, URL-safe base64
  return randomBytes(32).toString('base64url');
}

export function hashQrToken(rawToken, pepper = '') {
  return createHash('sha256')
    .update(`${pepper}:${rawToken}`)
    .digest('hex');
}

export function hashesMatch(hashA, hashB) {
  const a = Buffer.from(hashA || '', 'hex');
  const b = Buffer.from(hashB || '', 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
