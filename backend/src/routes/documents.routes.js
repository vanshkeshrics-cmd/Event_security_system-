import { jsonResponse } from '../config/env.js';

export async function handleDocumentsRoutes(_request, _url, _env) {
  // Stage 7: upload, RBAC-protected streaming view (never expose Drive URL), delete/replace
  return jsonResponse({ error: 'Document routes not implemented yet (Stage 7)' }, 501);
}
