// Constant opaque QR token helper.
// - Tokens contain zero personal data (no names, phones, Student IDs, or Drive links).
// - token_hash (SHA-256 + pepper) is stored for fast, constant-time lookup during scanning.
// - token_encrypted (AES-256-GCM derived from pepper) lets Team Leaders re-download
//   the exact same constant QR code without ever storing plaintext tokens in PostgreSQL.

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import QRCode from 'qrcode';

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

function deriveEncryptionKey(pepper) {
  if (!pepper || String(pepper).length < 16) {
    throw new Error('QR_TOKEN_PEPPER must be configured (at least 16 characters) to encrypt/decrypt QR tokens.');
  }
  return createHash('sha256').update(`sportika-qr-enc:${pepper}`).digest();
}

export function encryptQrToken(rawToken, pepper) {
  const key = deriveEncryptionKey(pepper);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(rawToken, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptQrToken(payload, pepper) {
  const parts = String(payload || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted QR token format.');
  }
  const key = deriveEncryptionKey(pepper);
  const iv = Buffer.from(parts[0], 'base64url');
  const authTag = Buffer.from(parts[1], 'base64url');
  const ciphertext = Buffer.from(parts[2], 'base64url');

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export async function generateQrSvgDataUrl(rawToken) {
  const svg = await QRCode.toString(rawToken, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 280,
    color: { dark: '#0b192c', light: '#ffffff' },
  });
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}
