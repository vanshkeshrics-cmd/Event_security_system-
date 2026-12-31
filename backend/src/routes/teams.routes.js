// Team registration & status routes (Stage 6).
// Security rules:
// - Never expose drive_file_id or raw Google Drive URLs to the frontend.
// - Always derive team_leader_id from verified JWT profile (never request body).
// - Ownership & assignment checks enforced strictly on every read/write.

import { jsonResponse } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole, ROLES } from '../middleware/rbac.js';
import { query, withTransaction } from '../services/db.js';
import { sendEmailEvent } from '../services/email.js';
import { decryptQrToken, generateQrSvgDataUrl } from '../services/qr.js';
import { isValidUuid, readJsonBody } from '../validators/common.validator.js';
import { formatPlayerCode, validateTeamInput } from '../validators/team.validator.js';

export function canAccessTeam({ user, teamLeaderId, assignedLeadId }) {
  if (!user || !user.is_active) return false;
  if (user.role === ROLES.ADMIN) return true;
  if (user.role === ROLES.TEAM_LEADER && user.id === teamLeaderId) return true;
  if (user.role === ROLES.VERIFICATION_LEAD && assignedLeadId && user.id === assignedLeadId) return true;
  return false;
}

export function findMissingDocuments(players, docs) {
  const docSet = new Set(docs.map((d) => `${d.player_id}:${d.document_type}`));
  const missing = [];
  for (const p of players) {
    if (!docSet.has(`${p.id}:NOC`)) missing.push({ playerCode: p.player_code, documentType: 'NOC' });
    if (!docSet.has(`${p.id}:STUDENT_ID`)) missing.push({ playerCode: p.player_code, documentType: 'STUDENT_ID' });
  }
  return missing;
}

export async function handleTeamsRoutes(request, url, env, cors = {}) {
  const { user, errorResponse } = await requireAuth(request, env, cors);
  if (errorResponse) return errorResponse;

  const path = url.pathname;
  const method = request.method;

  // ---------- GET /api/teams/mine (TEAM_LEADER) ----------
  if (path === '/api/teams/mine' && method === 'GET') {
    const roleError = requireRole(user, [ROLES.TEAM_LEADER]);
    if (roleError) return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403, cors);

    const { rows } = await query(
      `SELECT
         t.id,
         t.team_code,
         t.college_name,
         t.team_name,
         t.contact_number,
         t.team_status,
         t.submitted_at,
         t.completed_at,
         t.created_at,
         g.game_name,
         (SELECT COUNT(*)::int FROM players p WHERE p.team_id = t.id) AS player_count,
         (SELECT COUNT(*)::int FROM documents d JOIN players p ON p.id = d.player_id
           WHERE p.team_id = t.id) AS uploaded_docs,
         (SELECT COUNT(*)::int FROM documents d JOIN players p ON p.id = d.player_id
           WHERE p.team_id = t.id AND d.verification_status = 'VERIFIED') AS verified_docs,
         (SELECT COUNT(*)::int FROM documents d JOIN players p ON p.id = d.player_id
           WHERE p.team_id = t.id AND d.verification_status = 'REJECTED') AS rejected_docs,
         EXISTS (SELECT 1 FROM qr_tokens q WHERE q.team_id = t.id AND q.revoked_at IS NULL) AS has_qr
       FROM teams t
       JOIN games g ON g.id = t.game_id
       WHERE t.team_leader_id = $1
       ORDER BY t.created_at DESC`,
      [user.id],
      env
    );

    return jsonResponse({ teams: rows }, 200, cors);
  }

  // ---------- POST /api/teams (TEAM_LEADER creates draft team + players) ----------
  if (path === '/api/teams' && method === 'POST') {
    const roleError = requireRole(user, [ROLES.TEAM_LEADER]);
    if (roleError) return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403, cors);

    const { data, error } = await readJsonBody(request);
    if (error) return jsonResponse({ error }, 400, cors);

    const validation = validateTeamInput(data, env);
    if (!validation.valid) {
      return jsonResponse({ error: validation.errors.join(' '), errors: validation.errors }, 400, cors);
    }

    const gameId = String(data.gameId).trim();
    if (!isValidUuid(gameId)) {
      return jsonResponse({ error: 'Invalid game selected.' }, 400, cors);
    }

    const collegeName = String(data.collegeName).trim();
    const teamName = data.teamName ? String(data.teamName).trim() : null;
    const contactNumber = String(data.contactNumber).trim();
    const playersInput = data.players.map((p) => ({
      playerName: String(p.playerName).trim(),
      extraDetails: p.extraDetails && typeof p.extraDetails === 'object' && !Array.isArray(p.extraDetails)
        ? p.extraDetails
        : {},
    }));

    const result = await withTransaction(async (client) => {
      const { rows: gameRows } = await client.query(
        `SELECT id, game_name FROM games WHERE id = $1 AND is_active = TRUE`,
        [gameId]
      );
      if (gameRows.length === 0) {
        return { error: 'Selected game is not available for registration.', status: 400 };
      }

      const { rows: teamRows } = await client.query(
        `INSERT INTO teams (game_id, team_leader_id, college_name, team_name, contact_number, team_status)
         VALUES ($1, $2, $3, $4, $5, 'DRAFT')
         RETURNING id, team_code, game_id, college_name, team_name, contact_number, team_status, created_at`,
        [gameId, user.id, collegeName, teamName, contactNumber]
      );
      const team = teamRows[0];

      const players = [];
      for (let i = 0; i < playersInput.length; i += 1) {
        const playerCode = formatPlayerCode(i + 1);
        const { rows: pRows } = await client.query(
          `INSERT INTO players (team_id, player_code, player_name, extra_details)
           VALUES ($1, $2, $3, $4::jsonb)
           RETURNING id, player_code, player_name, extra_details, created_at`,
          [team.id, playerCode, playersInput[i].playerName, JSON.stringify(playersInput[i].extraDetails)]
        );
        players.push(pRows[0]);
      }

      await client.query(
        `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
         VALUES ($1, 'TEAM_CREATED', 'team', $2, $3::jsonb)`,
        [
          user.id,
          team.id,
          JSON.stringify({ teamCode: team.team_code, gameId, playerCount: players.length }),
        ]
      );

      return { team: { ...team, game_name: gameRows[0].game_name }, players };
    }, env);

    if (result.error) return jsonResponse({ error: result.error }, result.status, cors);
    return jsonResponse(result, 201, cors);
  }

  // ---------- GET /api/teams/:id ----------
  const teamDetailMatch = path.match(/^\/api\/teams\/([^/]+)$/);
  if (teamDetailMatch && method === 'GET') {
    const teamId = teamDetailMatch[1];
    if (!isValidUuid(teamId)) return jsonResponse({ error: 'Invalid team ID.' }, 400, cors);

    const { rows: teamRows } = await query(
      `SELECT
         t.id,
         t.team_code,
         t.game_id,
         t.team_leader_id,
         t.college_name,
         t.team_name,
         t.contact_number,
         t.team_status,
         t.submitted_at,
         t.completed_at,
         t.created_at,
         g.game_name,
         ta.verification_lead_id AS assigned_lead_id,
         vl.full_name AS assigned_lead_name,
         EXISTS (SELECT 1 FROM qr_tokens q WHERE q.team_id = t.id AND q.revoked_at IS NULL) AS has_qr
       FROM teams t
       JOIN games g ON g.id = t.game_id
       LEFT JOIN team_assignments ta ON ta.team_id = t.id AND ta.is_active = TRUE
       LEFT JOIN profiles vl ON vl.id = ta.verification_lead_id
       WHERE t.id = $1`,
      [teamId],
      env
    );

    if (teamRows.length === 0) return jsonResponse({ error: 'Team not found.' }, 404, cors);
    const team = teamRows[0];

    if (!canAccessTeam({ user, teamLeaderId: team.team_leader_id, assignedLeadId: team.assigned_lead_id })) {
      return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403, cors);
    }

    const { rows: players } = await query(
      `SELECT id, player_code, player_name, extra_details, created_at
       FROM players
       WHERE team_id = $1
       ORDER BY player_code ASC`,
      [teamId],
      env
    );

    // Intentionally excludes drive_file_id and any Drive URL
    const { rows: docs } = await query(
      `SELECT
         d.id,
         d.player_id,
         d.document_type,
         d.original_file_name,
         d.mime_type,
         d.file_size,
         d.verification_status,
         d.rejection_reason,
         d.verified_at,
         d.uploaded_at
       FROM documents d
       JOIN players p ON p.id = d.player_id
       WHERE p.team_id = $1`,
      [teamId],
      env
    );

    const docsByPlayer = new Map();
    let verifiedCount = 0;
    for (const d of docs) {
      if (d.verification_status === 'VERIFIED') verifiedCount += 1;
      const list = docsByPlayer.get(d.player_id) || [];
      list.push(d);
      docsByPlayer.set(d.player_id, list);
    }

    const enrichedPlayers = players.map((p) => ({
      ...p,
      documents: docsByPlayer.get(p.id) || [],
    }));

    return jsonResponse(
      {
        team,
        players: enrichedPlayers,
        progress: {
          requiredDocs: players.length * 2,
          uploadedDocs: docs.length,
          verifiedDocs: verifiedCount,
          isComplete: team.team_status === 'COMPLETED',
        },
      },
      200,
      cors
    );
  }

  // ---------- POST /api/teams/:id/submit (TEAM_LEADER submits complete roster) ----------
  const submitMatch = path.match(/^\/api\/teams\/([^/]+)\/submit$/);
  if (submitMatch && method === 'POST') {
    const teamId = submitMatch[1];
    if (!isValidUuid(teamId)) return jsonResponse({ error: 'Invalid team ID.' }, 400, cors);

    const roleError = requireRole(user, [ROLES.TEAM_LEADER]);
    if (roleError) return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403, cors);

    const result = await withTransaction(async (client) => {
      const { rows: teamRows } = await client.query(
        `SELECT id, team_code, team_leader_id, team_name, college_name, team_status
         FROM teams WHERE id = $1`,
        [teamId]
      );
      if (teamRows.length === 0) return { error: 'Team not found.', status: 404 };
      const team = teamRows[0];

      if (team.team_leader_id !== user.id) {
        return { error: 'Forbidden: you can only submit your own team.', status: 403 };
      }
      if (!['DRAFT', 'ACTION_REQUIRED'].includes(team.team_status)) {
        return { error: `Team cannot be submitted from status ${team.team_status}.`, status: 409 };
      }

      const { rows: players } = await client.query(
        `SELECT id, player_code FROM players WHERE team_id = $1 ORDER BY player_code ASC`,
        [teamId]
      );
      if (players.length === 0) {
        return { error: 'Add at least one player before submitting.', status: 400 };
      }

      const { rows: docs } = await client.query(
        `SELECT d.player_id, d.document_type
         FROM documents d
         JOIN players p ON p.id = d.player_id
         WHERE p.team_id = $1`,
        [teamId]
      );

      const missing = findMissingDocuments(players, docs);
      if (missing.length > 0) {
        return {
          error: 'Every player must have both NOC and Student ID uploaded before submitting.',
          missing,
          status: 400,
        };
      }

      const { rows: updatedRows } = await client.query(
        `UPDATE teams
         SET team_status = 'SUBMITTED', submitted_at = NOW()
         WHERE id = $1
         RETURNING id, team_code, team_status, submitted_at`,
        [teamId]
      );

      await client.query(
        `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
         VALUES ($1, 'TEAM_SUBMITTED', 'team', $2, $3::jsonb)`,
        [user.id, teamId, JSON.stringify({ teamCode: team.team_code, playerCount: players.length })]
      );

      return { team: updatedRows[0], emailMeta: { teamName: team.team_name || team.college_name, teamCode: team.team_code } };
    }, env);

    if (result.error) {
      return jsonResponse(
        { error: result.error, ...(result.missing ? { missing: result.missing } : {}) },
        result.status,
        cors
      );
    }

    // Best-effort confirmation email (only if Apps Script env vars are configured)
    if (env.gmailAppsScriptUrl && env.gmailWebhookSecret) {
      sendEmailEvent(
        {
          type: 'REGISTRATION_RECEIVED',
          to: user.email,
          payload: { leaderName: user.full_name, ...result.emailMeta },
        },
        env
      ).catch((err) => console.error('Registration email failed:', err?.message || err));
    }

    return jsonResponse({ team: result.team }, 200, cors);
  }

  // ---------- GET /api/teams/:id/qr (Unlocked ONLY after COMPLETED) ----------
  const qrMatch = path.match(/^\/api\/teams\/([^/]+)\/qr$/);
  if (qrMatch && method === 'GET') {
    const teamId = qrMatch[1];
    if (!isValidUuid(teamId)) return jsonResponse({ error: 'Invalid team ID.' }, 400, cors);

    const { rows: teamRows } = await query(
      `SELECT id, team_code, team_leader_id, team_status FROM teams WHERE id = $1`,
      [teamId],
      env
    );
    if (teamRows.length === 0) return jsonResponse({ error: 'Team not found.' }, 404, cors);
    const team = teamRows[0];

    if (user.role !== ROLES.ADMIN && team.team_leader_id !== user.id) {
      return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403, cors);
    }
    if (team.team_status !== 'COMPLETED') {
      return jsonResponse(
        { error: 'Team QR code unlocks only after every player NOC and Student ID is verified.' },
        403,
        cors
      );
    }

    const { rows: qrRows } = await query(
      `SELECT id, token_encrypted, created_at FROM qr_tokens WHERE team_id = $1 AND revoked_at IS NULL LIMIT 1`,
      [teamId],
      env
    );

    if (qrRows.length === 0) {
      return jsonResponse({ error: 'No active QR code found for this team.' }, 404, cors);
    }

    const qrRecord = qrRows[0];
    let qrImageDataUrl = null;
    if (qrRecord.token_encrypted && env.qrTokenPepper) {
      const rawToken = decryptQrToken(qrRecord.token_encrypted, env.qrTokenPepper);
      qrImageDataUrl = await generateQrSvgDataUrl(rawToken);
    }

    return jsonResponse(
      {
        teamId: team.id,
        teamCode: team.team_code,
        qrReady: Boolean(qrImageDataUrl),
        issuedAt: qrRecord.created_at,
        qrImageDataUrl,
      },
      200,
      cors
    );
  }

  return jsonResponse({ error: 'Teams endpoint not found' }, 404, cors);
}
