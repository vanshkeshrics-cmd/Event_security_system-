import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { extractBearerToken, verifyNeonAuthJwt } from '../src/middleware/auth.js';
import { requireRole, ROLES } from '../src/middleware/rbac.js';

const ISSUER = 'https://auth.example.neon.tech';
const testEnv = {
  neonAuthBaseUrl: `${ISSUER}/neondb/auth`,
  neonAuthOrigin: ISSUER,
  neonAuthJwksUrl: `${ISSUER}/neondb/auth/.well-known/jwks.json`,
};

async function makeKeyFixture() {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA');
  const pubJwk = await exportJWK(publicKey);
  pubJwk.kid = 'test-key-1';
  pubJwk.alg = 'EdDSA';
  const jwks = createLocalJWKSet({ keys: [pubJwk] });
  return { privateKey, jwks };
}

test('extractBearerToken parses Bearer token safely', () => {
  const req1 = new Request('http://localhost/api/auth/me', {
    headers: { Authorization: 'Bearer abc.def.ghi' },
  });
  const req2 = new Request('http://localhost/api/auth/me');
  assert.equal(extractBearerToken(req1), 'abc.def.ghi');
  assert.equal(extractBearerToken(req2), null);
});

test('verifyNeonAuthJwt accepts valid EdDSA JWT from Neon Auth', async () => {
  const { privateKey, jwks } = await makeKeyFixture();
  const token = await new SignJWT({ email: 'ADMIN@Example.com', name: 'Test Admin', email_verified: true })
    .setProtectedHeader({ alg: 'EdDSA', kid: 'test-key-1' })
    .setSubject('11111111-1111-1111-1111-111111111111')
    .setIssuer(ISSUER)
    .setAudience(ISSUER)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(privateKey);

  const identity = await verifyNeonAuthJwt(token, testEnv, jwks);
  assert.equal(identity.id, '11111111-1111-1111-1111-111111111111');
  assert.equal(identity.email, 'admin@example.com');
  assert.equal(identity.name, 'Test Admin');
  assert.equal(identity.emailVerified, true);
});

test('verifyNeonAuthJwt rejects wrong issuer', async () => {
  const { privateKey, jwks } = await makeKeyFixture();
  const token = await new SignJWT({ email: 'user@example.com' })
    .setProtectedHeader({ alg: 'EdDSA', kid: 'test-key-1' })
    .setSubject('11111111-1111-1111-1111-111111111111')
    .setIssuer('https://evil.example.com')
    .setAudience(ISSUER)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(privateKey);

  await assert.rejects(() => verifyNeonAuthJwt(token, testEnv, jwks));
});

test('verifyNeonAuthJwt rejects wrong audience', async () => {
  const { privateKey, jwks } = await makeKeyFixture();
  const token = await new SignJWT({ email: 'user@example.com' })
    .setProtectedHeader({ alg: 'EdDSA', kid: 'test-key-1' })
    .setSubject('11111111-1111-1111-1111-111111111111')
    .setIssuer(ISSUER)
    .setAudience('https://wrong-audience.example.com')
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(privateKey);

  await assert.rejects(() => verifyNeonAuthJwt(token, testEnv, jwks));
});

test('verifyNeonAuthJwt rejects expired token', async () => {
  const { privateKey, jwks } = await makeKeyFixture();
  const token = await new SignJWT({ email: 'user@example.com' })
    .setProtectedHeader({ alg: 'EdDSA', kid: 'test-key-1' })
    .setSubject('11111111-1111-1111-1111-111111111111')
    .setIssuer(ISSUER)
    .setAudience(ISSUER)
    .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
    .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
    .sign(privateKey);

  await assert.rejects(() => verifyNeonAuthJwt(token, testEnv, jwks));
});

test('verifyNeonAuthJwt rejects token signed with wrong key', async () => {
  const fixture = await makeKeyFixture();
  const attacker = await generateKeyPair('EdDSA');
  const forged = await new SignJWT({ email: 'admin@example.com' })
    .setProtectedHeader({ alg: 'EdDSA', kid: 'test-key-1' })
    .setSubject('11111111-1111-1111-1111-111111111111')
    .setIssuer(ISSUER)
    .setAudience(ISSUER)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(attacker.privateKey);

  await assert.rejects(() => verifyNeonAuthJwt(forged, testEnv, fixture.jwks));
});

test('requireRole enforces RBAC and active status', () => {
  assert.equal(requireRole(null, [ROLES.ADMIN]).status, 401);
  assert.equal(requireRole({ role: ROLES.ADMIN, is_active: false }, [ROLES.ADMIN]).status, 401);
  assert.equal(requireRole({ role: ROLES.TEAM_LEADER, is_active: true }, [ROLES.ADMIN]).status, 403);
  assert.equal(requireRole({ role: ROLES.ADMIN, is_active: true }, [ROLES.ADMIN]), null);
});
