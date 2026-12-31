// Auth routes:
//   GET  /api/auth/me              — Returns current user's authoritative profile & role.
//   POST /api/auth/bootstrap-admin — One-time initial ADMIN setup ONLY when zero ADMIN
//                                    profiles exist AND caller email === INITIAL_ADMIN_EMAIL.
//
// Sign-up, sign-in, password reset, and sign-out are handled directly by Managed
// Better Auth (NEON_AUTH_BASE_URL) from the frontend client.

import { jsonResponse } from '../config/env.js';
import { loadProfileById, requireIdentity } from '../middleware/auth.js';
import { withTransaction } from '../services/db.js';
import { checkRateLimit } from '../middleware/rate-limit.js';

export async function handleAuthRoutes(request, url, env, cors = {}) {
  const path = url.pathname;
  const method = request.method;

  const clientIp = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';
  const rate = checkRateLimit(`auth:${clientIp}`, { maxRequests: 60, windowMs: 60_000 });
  if (!rate.allowed) {
    return jsonResponse(
      { error: 'Too many requests. Please wait and try again.' },
      429,
      { ...cors, 'Retry-After': String(rate.retryAfterSec) }
    );
  }

  if (path === '/api/auth/me' && method === 'GET') {
    const { identity, errorResponse } = await requireIdentity(request, env, cors);
    if (errorResponse) return errorResponse;

    const profile = await loadProfileById(identity.id, env);
    if (!profile) {
      return jsonResponse(
        {
          provisioned: false,
          user: null,
          canBootstrapAdmin: Boolean(
            env.initialAdminEmail && identity.email === env.initialAdminEmail
          ),
        },
        200,
        cors
      );
    }

    if (!profile.is_active) {
      return jsonResponse({ error: 'Account is deactivated' }, 403, cors);
    }

    return jsonResponse(
      {
        provisioned: true,
        user: {
          id: profile.id,
          fullName: profile.full_name,
          email: profile.email,
          role: profile.role,
          phone: profile.phone,
          isActive: profile.is_active,
        },
      },
      200,
      cors
    );
  }

  if (path === '/api/auth/bootstrap-admin' && method === 'POST') {
    const { identity, errorResponse } = await requireIdentity(request, env, cors);
    if (errorResponse) return errorResponse;

    if (!env.initialAdminEmail || identity.email !== env.initialAdminEmail) {
      return jsonResponse({ error: 'Forbidden: not authorized for Admin bootstrap' }, 403, cors);
    }

    const result = await withTransaction(async (client) => {
      // Lock check to prevent race condition creating two initial admins
      await client.query(`LOCK TABLE profiles IN SHARE ROW EXCLUSIVE MODE`);

      const { rows: adminRows } = await client.query(
        `SELECT COUNT(*)::int AS admin_count FROM profiles WHERE role = 'ADMIN'`
      );
      if (adminRows[0].admin_count > 0) {
        return { alreadyBootstrapped: true };
      }

      const fullName = identity.name || env.initialAdminName || 'SPORTIKA Admin';
      const { rows } = await client.query(
        `INSERT INTO profiles (id, full_name, email, role, is_active)
         VALUES ($1, $2, $3, 'ADMIN', TRUE)
         ON CONFLICT (id) DO NOTHING
         RETURNING id, full_name, email, role, is_active`,
        [identity.id, fullName, identity.email]
      );

      if (rows.length === 0) {
        return { alreadyExists: true };
      }

      await client.query(
        `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
         VALUES ($1, 'ADMIN_BOOTSTRAPPED', 'profile', $1, $2::jsonb)`,
        [identity.id, JSON.stringify({ role: 'ADMIN' })]
      );

      return { profile: rows[0] };
    }, env);

    if (result.alreadyBootstrapped) {
      return jsonResponse({ error: 'Admin account has already been initialized' }, 409, cors);
    }
    if (result.alreadyExists) {
      return jsonResponse({ error: 'Profile already exists for this user' }, 409, cors);
    }

    return jsonResponse(
      {
        user: {
          id: result.profile.id,
          fullName: result.profile.full_name,
          email: result.profile.email,
          role: result.profile.role,
          isActive: result.profile.is_active,
        },
      },
      201,
      cors
    );
  }

  return jsonResponse({ error: 'Auth endpoint not found' }, 404, cors);
}
