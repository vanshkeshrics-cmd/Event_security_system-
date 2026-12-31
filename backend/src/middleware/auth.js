// Authentication middleware — verifies Managed Better Auth (Neon Auth) JWTs
// against NEON_AUTH_JWKS_URL using issuer & audience = origin(NEON_AUTH_BASE_URL).
// Loads the user's authoritative role and active status from public.profiles.
// Fails closed: missing/invalid/expired token always returns 401.

import { createRemoteJWKSet, jwtVerify } from 'jose';
import { jsonResponse } from '../config/env.js';
import { query } from '../services/db.js';

let cachedJwksUrl = '';
let cachedJwks = null;

function getJwks(jwksUrl) {
  if (!cachedJwks || cachedJwksUrl !== jwksUrl) {
    cachedJwks = createRemoteJWKSet(new URL(jwksUrl));
    cachedJwksUrl = jwksUrl;
  }
  return cachedJwks;
}

export function extractBearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export async function verifyNeonAuthJwt(token, env, jwksOverride = null) {
  if (!token) return null;
  if (!env.neonAuthJwksUrl && !jwksOverride) {
    throw new Error('NEON_AUTH_JWKS_URL is not configured.');
  }
  if (!env.neonAuthOrigin) {
    throw new Error('NEON_AUTH_BASE_URL is not configured or invalid.');
  }

  const jwks = jwksOverride || getJwks(env.neonAuthJwksUrl);
  const { payload } = await jwtVerify(token, jwks, {
    issuer: env.neonAuthOrigin,
    audience: env.neonAuthOrigin,
  });

  if (!payload.sub) {
    return null;
  }

  return {
    id: String(payload.sub),
    email: String(payload.email || '').trim().toLowerCase(),
    name: String(payload.name || '').trim(),
    emailVerified: Boolean(payload.email_verified ?? payload.emailVerified ?? false),
  };
}

export async function getAuthenticatedIdentity(request, env, jwksOverride = null) {
  const token = extractBearerToken(request);
  if (!token) return null;

  try {
    return await verifyNeonAuthJwt(token, env, jwksOverride);
  } catch (err) {
    if (err?.message?.includes('not configured')) {
      throw err;
    }
    return null;
  }
}

export async function loadProfileById(userId, env) {
  const { rows } = await query(
    `SELECT id, full_name, email, role, phone, is_active, created_at, updated_at
     FROM profiles
     WHERE id = $1
     LIMIT 1`,
    [userId],
    env
  );
  return rows[0] || null;
}

export async function requireIdentity(request, env, cors = {}) {
  const identity = await getAuthenticatedIdentity(request, env);
  if (!identity) {
    return {
      identity: null,
      errorResponse: jsonResponse({ error: 'Authentication required' }, 401, cors),
    };
  }
  return { identity, errorResponse: null };
}

export async function requireAuth(request, env, cors = {}) {
  const { identity, errorResponse } = await requireIdentity(request, env, cors);
  if (errorResponse) {
    return { user: null, errorResponse };
  }

  const profile = await loadProfileById(identity.id, env);
  if (!profile) {
    return {
      user: null,
      errorResponse: jsonResponse(
        { error: 'Account profile not provisioned. Complete setup or contact Admin.' },
        403,
        cors
      ),
    };
  }

  if (!profile.is_active) {
    return {
      user: null,
      errorResponse: jsonResponse({ error: 'Account is deactivated' }, 403, cors),
    };
  }

  return { user: profile, errorResponse: null };
}
