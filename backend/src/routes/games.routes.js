// Games routes (authenticated users read active games for registration dropdown).

import { jsonResponse } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { query } from '../services/db.js';

export async function handleGamesRoutes(request, url, env, cors = {}) {
  const { errorResponse } = await requireAuth(request, env, cors);
  if (errorResponse) return errorResponse;

  if (url.pathname === '/api/games' && request.method === 'GET') {
    const { rows } = await query(
      `SELECT id, game_name, description
       FROM games
       WHERE is_active = TRUE
       ORDER BY game_name ASC`,
      [],
      env
    );
    return jsonResponse({ games: rows }, 200, cors);
  }

  return jsonResponse({ error: 'Games endpoint not found' }, 404, cors);
}
