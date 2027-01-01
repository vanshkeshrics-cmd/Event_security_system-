// SPORTIKA Backend API Entry Point (Plain JavaScript, ES Modules)

import { getEnv, jsonResponse } from './config/env.js';
import { handleAuthRoutes } from './routes/auth.routes.js';
import { handleAdminRoutes } from './routes/admin.routes.js';
import { handleGamesRoutes } from './routes/games.routes.js';
import { handleTeamsRoutes } from './routes/teams.routes.js';
import { handleDocumentsRoutes } from './routes/documents.routes.js';
import { handleVerificationRoutes } from './routes/verification.routes.js';
import { handleAttendanceRoutes } from './routes/attendance.routes.js';
import { handleLogsRoutes } from './routes/logs.routes.js';
import { query } from './services/db.js';

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!origin || !env.allowedOrigins.includes(origin)) {
    return {};
  }
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, runtimeEnv) {
    const env = getEnv(runtimeEnv || process.env);
    const cors = getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === '/health' || path === '/api/health') {
        const { rows } = await query('SELECT 1 AS ok', [], env);
        return jsonResponse(
          { status: 'ok', service: 'sportika-api', db: rows[0]?.ok === 1 ? 'connected' : 'error' },
          200,
          cors
        );
      }
      if (path.startsWith('/api/auth')) return await handleAuthRoutes(request, url, env, cors);
      if (path.startsWith('/api/admin/logs')) return await handleLogsRoutes(request, url, env, cors);
      if (path.startsWith('/api/admin')) return await handleAdminRoutes(request, url, env, cors);
      if (path.startsWith('/api/games')) return await handleGamesRoutes(request, url, env, cors);
      if (path.startsWith('/api/teams')) return await handleTeamsRoutes(request, url, env, cors);
      if (path.startsWith('/api/verification')) return await handleVerificationRoutes(request, url, env, cors);
      if (path.startsWith('/api/attendance')) return await handleAttendanceRoutes(request, url, env, cors);
      if (path.startsWith('/api/documents') || path.startsWith('/api/players/')) {
        return await handleDocumentsRoutes(request, url, env, cors);
      }

      return jsonResponse({ error: 'Not found' }, 404, cors);
    } catch (err) {
      console.error('Unhandled API error:', err?.message || err);
      return jsonResponse({ error: 'Internal server error' }, 500, cors);
    }
  },
};
