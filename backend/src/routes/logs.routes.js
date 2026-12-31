import { jsonResponse } from '../config/env.js';

export async function handleLogsRoutes(_request, _url, _env) {
  // Stage 5: GET /api/admin/logs (non-sensitive audit records only)
  return jsonResponse({ error: 'Logs routes not implemented yet (Stage 5)' }, 501);
}
