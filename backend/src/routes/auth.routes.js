import { jsonResponse } from '../config/env.js';

export async function handleAuthRoutes(_request, _url, _env) {
  // Stage 2: /api/auth/me, /api/auth/logout
  return jsonResponse({ error: 'Auth routes not implemented yet (Stage 2)' }, 501);
}
