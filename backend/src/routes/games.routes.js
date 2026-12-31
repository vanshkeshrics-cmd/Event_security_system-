import { jsonResponse } from '../config/env.js';

export async function handleGamesRoutes(_request, _url, _env) {
  // Stage 5/6: GET /api/games (active games list)
  return jsonResponse({ error: 'Games routes not implemented yet (Stage 5)' }, 501);
}
