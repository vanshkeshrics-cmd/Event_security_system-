import { jsonResponse } from '../config/env.js';

export async function handleAdminRoutes(_request, _url, _env) {
  // Stage 5: dashboard, users, games, teams, assignments, attendance summary, logs, revoke-qr
  return jsonResponse({ error: 'Admin routes not implemented yet (Stage 5)' }, 501);
}
