import { jsonResponse } from '../config/env.js';

export async function handleTeamsRoutes(_request, _url, _env) {
  // Stage 6: POST /api/teams, GET /api/teams/mine, GET /api/teams/:id, POST /api/teams/:id/submit, GET /api/teams/:id/qr
  return jsonResponse({ error: 'Team routes not implemented yet (Stage 6)' }, 501);
}
