// Authentication middleware (Stage 2: connect to Neon Auth / Better Auth).
// Fails closed: returns null/401 until real session verification is configured.

import { jsonResponse } from '../config/env.js';

export async function getAuthenticatedUser(_request, _env) {
  // TODO (Stage 2): Verify Neon Auth session cookie/token against Neon Auth
  // and load the user's profile row (including active status & role) from PostgreSQL.
  return null;
}

export async function requireAuth(request, env) {
  const user = await getAuthenticatedUser(request, env);
  if (!user || !user.is_active) {
    return {
      user: null,
      errorResponse: jsonResponse({ error: 'Authentication required' }, 401),
    };
  }
  return { user, errorResponse: null };
}
