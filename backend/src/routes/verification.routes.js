import { jsonResponse } from '../config/env.js';

export async function handleVerificationRoutes(_request, _url, _env) {
  // Stage 8: assigned teams, per-document VERIFIED/REJECTED, complete team
  // (checks DB is_team_verification_complete() -> generates constant QR -> triggers Gmail)
  return jsonResponse({ error: 'Verification routes not implemented yet (Stage 8)' }, 501);
}
