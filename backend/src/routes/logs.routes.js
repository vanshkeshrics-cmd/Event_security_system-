// Admin activity logs route (ADMIN only — non-sensitive metadata only).

import { jsonResponse } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole, ROLES } from '../middleware/rbac.js';
import { query } from '../services/db.js';
import { clampPagination } from '../validators/common.validator.js';

export async function handleLogsRoutes(request, url, env, cors = {}) {
  const { user, errorResponse } = await requireAuth(request, env, cors);
  if (errorResponse) return errorResponse;

  const roleError = requireRole(user, [ROLES.ADMIN]);
  if (roleError) return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403, cors);

  if (url.pathname === '/api/admin/logs' && request.method === 'GET') {
    const { limit, offset } = clampPagination(url, { defaultLimit: 50, maxLimit: 200 });
    const actionFilter = (url.searchParams.get('action') || '').trim();

    const params = [];
    let whereSql = '';
    if (actionFilter) {
      params.push(actionFilter);
      whereSql = `WHERE l.action = $${params.length}`;
    }

    params.push(limit, offset);
    const { rows } = await query(
      `SELECT
         l.id,
         l.action,
         l.target_type,
         l.target_id,
         l.details,
         l.created_at,
         p.full_name AS actor_name,
         p.email AS actor_email
       FROM activity_logs l
       LEFT JOIN profiles p ON p.id = l.actor_user_id
       ${whereSql}
       ORDER BY l.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
      env
    );

    const { rows: countRows } = await query(
      `SELECT COUNT(*)::int AS total FROM activity_logs l ${whereSql}`,
      actionFilter ? [actionFilter] : [],
      env
    );

    return jsonResponse({ logs: rows, total: countRows[0].total, limit, offset }, 200, cors);
  }

  return jsonResponse({ error: 'Logs endpoint not found' }, 404, cors);
}
