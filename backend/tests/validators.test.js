import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDocumentUpload } from '../src/validators/file.validator.js';
import { formatPlayerCode, validateTeamInput } from '../src/validators/team.validator.js';
import { generateOpaqueQrToken, hashQrToken, hashesMatch } from '../src/services/qr.js';

const baseEnv = {
  allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
  maxDocumentSizeBytes: 5 * 1024 * 1024,
  maxPlayersPerTeam: 20,
};

test('accepts valid PDF with matching magic bytes', () => {
  const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  const res = validateDocumentUpload(
    { documentType: 'NOC', originalFileName: 'my-noc.pdf', mimeType: 'application/pdf', bytes },
    baseEnv
  );
  assert.equal(res.valid, true);
  assert.equal(res.safeCanonicalName, 'NOC.pdf');
});

test('rejects spoofed PDF with wrong magic bytes', () => {
  const bytes = new Uint8Array([0x00, 0x00, 0x00, 0x00]);
  const res = validateDocumentUpload(
    { documentType: 'NOC', originalFileName: 'fake.pdf', mimeType: 'application/pdf', bytes },
    baseEnv
  );
  assert.equal(res.valid, false);
});

test('rejects oversized file', () => {
  const bytes = new Uint8Array(6 * 1024 * 1024);
  bytes.set([0x25, 0x50, 0x44, 0x46]);
  const res = validateDocumentUpload(
    { documentType: 'STUDENT_ID', originalFileName: 'big.pdf', mimeType: 'application/pdf', bytes },
    baseEnv
  );
  assert.equal(res.valid, false);
});

test('formats sequential player folder codes', () => {
  assert.equal(formatPlayerCode(1), 'PLAYER_001');
  assert.equal(formatPlayerCode(12), 'PLAYER_012');
});

test('validates team payload and enforces max players', () => {
  const ok = validateTeamInput(
    { gameId: 'g1', collegeName: 'ABC College', contactNumber: '9876543210', players: [{ playerName: 'Asha' }] },
    baseEnv
  );
  assert.equal(ok.valid, true);

  const tooMany = validateTeamInput(
    {
      gameId: 'g1',
      collegeName: 'ABC College',
      contactNumber: '9876543210',
      players: Array.from({ length: 21 }, (_, i) => ({ playerName: `Player ${i}` })),
    },
    baseEnv
  );
  assert.equal(tooMany.valid, false);
});

test('generates opaque QR token and verifies hashed match', () => {
  const token = generateOpaqueQrToken();
  const h1 = hashQrToken(token, 'pepper');
  const h2 = hashQrToken(token, 'pepper');
  const hWrong = hashQrToken('other-token', 'pepper');
  assert.equal(hashesMatch(h1, h2), true);
  assert.equal(hashesMatch(h1, hWrong), false);
});
