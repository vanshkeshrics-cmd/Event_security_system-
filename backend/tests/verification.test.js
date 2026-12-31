import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptQrToken,
  encryptQrToken,
  generateOpaqueQrToken,
  generateQrSvgDataUrl,
} from '../src/services/qr.js';
import { validateVerificationDecision } from '../src/routes/verification.routes.js';

const PEPPER = 'test-pepper-at-least-16-chars-long';

test('encryptQrToken and decryptQrToken round-trip safely with AES-256-GCM', () => {
  const raw = generateOpaqueQrToken();
  const enc = encryptQrToken(raw, PEPPER);
  assert.notEqual(enc, raw);
  assert.equal(decryptQrToken(enc, PEPPER), raw);
});

test('decryptQrToken fails with wrong pepper or tampered ciphertext', () => {
  const raw = generateOpaqueQrToken();
  const enc = encryptQrToken(raw, PEPPER);
  assert.throws(() => decryptQrToken(enc, 'wrong-pepper-value-12345'));
  assert.throws(() => decryptQrToken(`${enc}x`, PEPPER));
});

test('generateQrSvgDataUrl returns CSP-safe base64 SVG data URL', async () => {
  const raw = generateOpaqueQrToken();
  const dataUrl = await generateQrSvgDataUrl(raw);
  assert.ok(dataUrl.startsWith('data:image/svg+xml;base64,'));
});

test('validateVerificationDecision requires rejection reason for REJECTED', () => {
  assert.equal(validateVerificationDecision({ status: 'VERIFIED' }).valid, true);
  assert.equal(validateVerificationDecision({ status: 'REJECTED', rejectionReason: '' }).valid, false);
  assert.equal(validateVerificationDecision({ status: 'REJECTED', rejectionReason: 'Blurry ID scan' }).valid, true);
  assert.equal(validateVerificationDecision({ status: 'PENDING' }).valid, false);
});
