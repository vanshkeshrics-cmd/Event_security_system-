import { jsonResponse } from '../config/env.js';

export async function handleAttendanceRoutes(_request, _url, _env) {
  // Stage 9: POST /api/attendance/scan, POST /api/attendance/teams/:id
  return jsonResponse({ error: 'Attendance routes not implemented yet (Stage 9)' }, 501);
}
