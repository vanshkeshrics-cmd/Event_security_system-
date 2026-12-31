// Event-day QR attendance routes (Stage 9 — inside Verification Lead portal).
// Security guarantees:
// - QR token is opaque and hashed with server pepper before DB lookup (never logged).
// - Revoked or invalid QR tokens are rejected.
// - Only the actively assigned VERIFICATION_LEAD can mark attendance for a team.
// - Prevents duplicate attendance submissions per (team, event_session_id) and
//   per (player_id, event_session_id) at both API and PostgreSQL constraint layers.

import { jsonResponse } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { checkRateLimit } from '../middleware/rate-limit.js';
import { requireRole, ROLES } from '../middleware/rbac.js';
import { query, withTransaction } from '../services/db.js';
import { hashQrToken } from '../services/qr.js';
import { isValidUuid, readJsonBody } from '../validators/common.validator.js';

export function sanitizeSessionId(raw, fallback = 'MAIN') {
  const val = String(raw || fallback).trim().toUpperCase();
  if (!/^[A-Z0-9_-]{1,40}$/.test(val)) return null;
  return val;
}

export function validateAttendanceRecords(records) {
  if (!Array.isArray(records) || records.length === 0) {
    return { valid: false, error: 'Attendance records are required for every player.' };
  }

  const seen = new Set();
  const normalized = [];
  for (const r of records) {
    const playerId = String(r?.playerId || '').trim();
    const status = String(r?.status || '').trim().toUpperCase();

    if (!isValidUuid(playerId)) {
      return { valid: false, error: 'Invalid player ID in attendance records.' };
    }
    if (!['PRESENT', 'ABSENT'].includes(status)) {
      return { valid: false, error: 'Attendance status must be PRESENT or ABSENT.' };
    }
    if (seen.has(playerId)) {
      return { valid: false, error: 'Duplicate player entry in attendance submission.' };
    }
    seen.add(playerId);
    normalized.push({ playerId, status });
  }

  return { valid: true, records: normalized };
}

export function computeHeadcount(records) {
  let presentCount = 0;
  let absentCount = 0;
  for (const r of records) {
    const status = r.attendance_status || r.status;
    if (status === 'PRESENT') presentCount += 1;
    else if (status === 'ABSENT') absentCount += 1;
  }
  return { presentCount, absentCount, totalCount: presentCount + absentCount };
}

export async function handleAttendanceRoutes(request, url, env, cors = {}) {
  const { user, errorResponse } = await requireAuth(request, env, cors);
  if (errorResponse) return errorResponse;

  const roleError = requireRole(user, [ROLES.VERIFICATION_LEAD, ROLES.ADMIN]);
  if (roleError) return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403, cors);

  const path = url.pathname;
  const method = request.method;

  // ---------- POST /api/attendance/scan ----------
  if (path === '/api/attendance/scan' && method === 'POST') {
    const rate = checkRateLimit(`qr-scan:${user.id}`, { maxRequests: 60, windowMs: 60_000 });
    if (!rate.allowed) {
      return jsonResponse(
        { error: 'Too many QR scan attempts. Please wait and try again.' },
        429,
        { ...cors, 'Retry-After': String(rate.retryAfterSec) }
      );
    }

    const { data, error } = await readJsonBody(request);
    if (error) return jsonResponse({ error }, 400, cors);

    const rawToken = String(data?.qrToken || '').trim();
    if (!rawToken || rawToken.length > 200) {
      return jsonResponse({ error: 'A valid QR token is required.' }, 400, cors);
    }

    const eventSessionId = sanitizeSessionId(data?.eventSessionId, env.defaultEventSessionId);
    if (!eventSessionId) {
      return jsonResponse({ error: 'Invalid event session ID.' }, 400, cors);
    }

    const tokenHash = hashQrToken(rawToken, env.qrTokenPepper);
    const { rows: matches } = await query(
      `SELECT
         t.id, t.team_code, t.college_name, t.team_name, t.team_status,
         g.game_name,
         ta.verification_lead_id AS assigned_lead_id
       FROM qr_tokens q
       JOIN teams t ON t.id = q.team_id
       JOIN games g ON g.id = t.game_id
       LEFT JOIN team_assignments ta ON ta.team_id = t.id AND ta.is_active = TRUE
       WHERE q.token_hash = $1 AND q.revoked_at IS NULL
       LIMIT 1`,
      [tokenHash],
      env
    );

    if (matches.length === 0) {
      return jsonResponse({ error: 'Invalid or revoked QR code.' }, 404, cors);
    }

    const team = matches[0];
    if (team.team_status !== 'COMPLETED') {
      return jsonResponse({ error: 'This team has not completed verification.' }, 409, cors);
    }

    if (user.role !== ROLES.ADMIN && team.assigned_lead_id !== user.id) {
      return jsonResponse({ error: 'Forbidden: this team is not assigned to you.' }, 403, cors);
    }

    const { rows: players } = await query(
      `SELECT
         p.id, p.player_code, p.player_name,
         a.attendance_status, a.marked_at
       FROM players p
       LEFT JOIN attendance a
         ON a.player_id = p.id AND a.event_session_id = $2
       WHERE p.team_id = $1
       ORDER BY p.player_code ASC`,
      [team.id, eventSessionId],
      env
    );

    const alreadyRecorded = players.some((p) => Boolean(p.attendance_status));
    const headcount = computeHeadcount(players);

    return jsonResponse(
      {
        team: {
          id: team.id,
          team_code: team.team_code,
          college_name: team.college_name,
          team_name: team.team_name,
          game_name: team.game_name,
        },
        eventSessionId,
        players,
        alreadyRecorded,
        ...headcount,
      },
      200,
      cors
    );
  }

  // ---------- POST /api/attendance/teams/:id ----------
  const saveMatch = path.match(/^\/api\/attendance\/teams\/([^/]+)$/);
  if (saveMatch && method === 'POST') {
    const teamId = saveMatch[1];
    if (!isValidUuid(teamId)) return jsonResponse({ error: 'Invalid team ID.' }, 400, cors);

    if (user.role !== ROLES.VERIFICATION_LEAD) {
      return jsonResponse({ error: 'Forbidden: only assigned Verification Leads record attendance.' }, 403, cors);
    }

    const { data, error } = await readJsonBody(request);
    if (error) return jsonResponse({ error }, 400, cors);

    const eventSessionId = sanitizeSessionId(data?.eventSessionId, env.defaultEventSessionId);
    if (!eventSessionId) return jsonResponse({ error: 'Invalid event session ID.' }, 400, cors);

    const validated = validateAttendanceRecords(data?.records);
    if (!validated.valid) return jsonResponse({ error: validated.error }, 400, cors);

    const result = await withTransaction(async (client) => {
      const { rows: teamRows } = await client.query(
        `SELECT t.id, t.team_code, t.team_status, ta.verification_lead_id AS assigned_lead_id
         FROM teams t
         LEFT JOIN team_assignments ta ON ta.team_id = t.id AND ta.is_active = TRUE
         WHERE t.id = $1`,
        [teamId]
      );
      if (teamRows.length === 0) return { error: 'Team not found.', status: 404 };
      const team = teamRows[0];

      if (team.assigned_lead_id !== user.id) {
        return { error: 'Forbidden: this team is not assigned to you.', status: 403 };
      }
      if (team.team_status !== 'COMPLETED') {
        return { error: 'Attendance can only be recorded for COMPLETED teams.', status: 409 };
      }

      const { rows: existing } = await client.query(
        `SELECT COUNT(*)::int AS count FROM attendance WHERE team_id = $1 AND event_session_id = $2`,
        [teamId, eventSessionId]
      );
      if (existing[0].count > 0) {
        return { error: 'Attendance has already been submitted for this team and session.', status: 409 };
      }

      const { rows: roster } = await client.query(
        `SELECT id FROM players WHERE team_id = $1`,
        [teamId]
      );
      const rosterIds = new Set(roster.map((r) => r.id));

      if (validated.records.length !== rosterIds.size) {
        return { error: 'Attendance must include every registered player in the team.', status: 400 };
      }
      for (const rec of validated.records) {
        if (!rosterIds.has(rec.playerId)) {
          return { error: 'Submitted player does not belong to this team.', status: 400 };
        }
      }

      for (const rec of validated.records) {
        await client.query(
          `INSERT INTO attendance (team_id, player_id, event_session_id, attendance_status, marked_by)
           VALUES ($1, $2, $3, $4, $5)`,
          [teamId, rec.playerId, eventSessionId, rec.status, user.id]
        );
      }

      const headcount = computeHeadcount(validated.records);
      await client.query(
        `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
         VALUES ($1, 'ATTENDANCE_RECORDED', 'team', $2, $3::jsonb)`,
        [
          user.id,
          teamId,
          JSON.stringify({
            teamCode: team.team_code,
            eventSessionId,
            presentCount: headcount.presentCount,
            absentCount: headcount.absentCount,
          }),
        ]
      );

      return { teamCode: team.team_code, eventSessionId, ...headcount };
    }, env);

    if (result.error) return jsonResponse({ error: result.error }, result.status, cors);
    return jsonResponse(result, 201, cors);
  }

  return jsonResponse({ error: 'Attendance endpoint not found' }, 404, cors);
}
