// Verification Lead portal routes (Stage 8).
// Rules enforced strictly on the backend & database:
// - VERIFICATION_LEAD sees and reviews ONLY actively assigned teams.
// - Every document review (VERIFIED / REJECTED) requires a reason when REJECTED.
// - Team completion checks PostgreSQL function is_team_verification_complete(team_id),
//   requiring BOTH NOC and STUDENT_ID VERIFIED for EVERY player.
// - Completion issues one constant opaque QR token (hashed + AES-256-GCM encrypted)
//   and triggers an automated Gmail notification (best-effort) to the Team Leader.

import { jsonResponse } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole, ROLES } from '../middleware/rbac.js';
import { query, withTransaction } from '../services/db.js';
import { sendEmailEvent } from '../services/email.js';
import { encryptQrToken, generateOpaqueQrToken, hashQrToken } from '../services/qr.js';
import { canAccessTeam } from './teams.routes.js';
import { isValidUuid, readJsonBody } from '../validators/common.validator.js';

export function validateVerificationDecision(data) {
  const status = String(data?.status || '').trim().toUpperCase();
  const rejectionReason = data?.rejectionReason ? String(data.rejectionReason).trim() : '';

  if (!['VERIFIED', 'REJECTED'].includes(status)) {
    return { valid: false, error: 'Status must be VERIFIED or REJECTED.' };
  }
  if (status === 'REJECTED' && rejectionReason.length < 3) {
    return { valid: false, error: 'A clear rejection reason (at least 3 characters) is required.' };
  }
  if (rejectionReason.length > 500) {
    return { valid: false, error: 'Rejection reason must be 500 characters or fewer.' };
  }
  return { valid: true, status, rejectionReason: status === 'REJECTED' ? rejectionReason : null };
}

export async function handleVerificationRoutes(request, url, env, cors = {}) {
  const { user, errorResponse } = await requireAuth(request, env, cors);
  if (errorResponse) return errorResponse;

  const roleError = requireRole(user, [ROLES.VERIFICATION_LEAD, ROLES.ADMIN]);
  if (roleError) return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403, cors);

  const path = url.pathname;
  const method = request.method;

  // ---------- GET /api/verification/teams (Assigned teams for lead; all active for admin) ----------
  if (path === '/api/verification/teams' && method === 'GET') {
    const isAdmin = user.role === ROLES.ADMIN;
    const { rows } = await query(
      `SELECT
         t.id,
         t.team_code,
         t.college_name,
         t.team_name,
         t.team_status,
         t.submitted_at,
         t.completed_at,
         g.game_name,
         (SELECT COUNT(*)::int FROM players p WHERE p.team_id = t.id) AS player_count,
         (SELECT COUNT(*)::int FROM documents d JOIN players p ON p.id = d.player_id
           WHERE p.team_id = t.id AND d.verification_status = 'VERIFIED') AS verified_docs,
         (SELECT COUNT(*)::int FROM documents d JOIN players p ON p.id = d.player_id
           WHERE p.team_id = t.id AND d.verification_status = 'PENDING') AS pending_docs,
         (SELECT COUNT(*)::int FROM documents d JOIN players p ON p.id = d.player_id
           WHERE p.team_id = t.id AND d.verification_status = 'REJECTED') AS rejected_docs
       FROM teams t
       JOIN games g ON g.id = t.game_id
       ${isAdmin
         ? `WHERE t.team_status <> 'DRAFT'`
         : `JOIN team_assignments ta ON ta.team_id = t.id AND ta.is_active = TRUE
            WHERE ta.verification_lead_id = $1`}
       ORDER BY t.submitted_at DESC NULLS LAST, t.created_at DESC`,
      isAdmin ? [] : [user.id],
      env
    );

    return jsonResponse({ teams: rows }, 200, cors);
  }

  // ---------- GET /api/verification/teams/:id ----------
  const detailMatch = path.match(/^\/api\/verification\/teams\/([^/]+)$/);
  if (detailMatch && method === 'GET') {
    const teamId = detailMatch[1];
    if (!isValidUuid(teamId)) return jsonResponse({ error: 'Invalid team ID.' }, 400, cors);

    const { rows: teamRows } = await query(
      `SELECT
         t.id, t.team_code, t.team_leader_id, t.college_name, t.team_name,
         t.contact_number, t.team_status, t.submitted_at, t.completed_at,
         g.game_name,
         ta.verification_lead_id AS assigned_lead_id,
         is_team_verification_complete(t.id) AS eligible_for_completion
       FROM teams t
       JOIN games g ON g.id = t.game_id
       LEFT JOIN team_assignments ta ON ta.team_id = t.id AND ta.is_active = TRUE
       WHERE t.id = $1`,
      [teamId],
      env
    );

    if (teamRows.length === 0) return jsonResponse({ error: 'Team not found.' }, 404, cors);
    const team = teamRows[0];

    if (!canAccessTeam({ user, teamLeaderId: team.team_leader_id, assignedLeadId: team.assigned_lead_id })) {
      return jsonResponse({ error: 'Forbidden: this team is not assigned to you.' }, 403, cors);
    }

    const { rows: players } = await query(
      `SELECT id, player_code, player_name FROM players WHERE team_id = $1 ORDER BY player_code ASC`,
      [teamId],
      env
    );

    // Intentionally excludes drive_file_id
    const { rows: docs } = await query(
      `SELECT
         d.id, d.player_id, d.document_type, d.original_file_name,
         d.mime_type, d.file_size, d.verification_status,
         d.rejection_reason, d.verified_at, d.uploaded_at
       FROM documents d
       JOIN players p ON p.id = d.player_id
       WHERE p.team_id = $1`,
      [teamId],
      env
    );

    const docsByPlayer = new Map();
    let verifiedDocs = 0;
    for (const d of docs) {
      if (d.verification_status === 'VERIFIED') verifiedDocs += 1;
      const list = docsByPlayer.get(d.player_id) || [];
      list.push(d);
      docsByPlayer.set(d.player_id, list);
    }

    return jsonResponse(
      {
        team,
        players: players.map((p) => ({ ...p, documents: docsByPlayer.get(p.id) || [] })),
        progress: {
          requiredDocs: players.length * 2,
          uploadedDocs: docs.length,
          verifiedDocs,
          eligibleForCompletion: Boolean(team.eligible_for_completion),
        },
      },
      200,
      cors
    );
  }

  // ---------- PATCH /api/verification/documents/:id ----------
  const docMatch = path.match(/^\/api\/verification\/documents\/([^/]+)$/);
  if (docMatch && method === 'PATCH') {
    const docId = docMatch[1];
    if (!isValidUuid(docId)) return jsonResponse({ error: 'Invalid document ID.' }, 400, cors);

    if (user.role !== ROLES.VERIFICATION_LEAD) {
      return jsonResponse({ error: 'Forbidden: only assigned Verification Leads review documents.' }, 403, cors);
    }

    const { data, error } = await readJsonBody(request);
    if (error) return jsonResponse({ error }, 400, cors);

    const decision = validateVerificationDecision(data);
    if (!decision.valid) return jsonResponse({ error: decision.error }, 400, cors);

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT
           d.id, d.document_type, p.player_code,
           t.id AS team_id, t.team_code, t.team_name, t.college_name, t.team_status,
           tl.full_name AS leader_name, tl.email AS leader_email,
           ta.verification_lead_id AS assigned_lead_id
         FROM documents d
         JOIN players p ON p.id = d.player_id
         JOIN teams t ON t.id = p.team_id
         JOIN profiles tl ON tl.id = t.team_leader_id
         LEFT JOIN team_assignments ta ON ta.team_id = t.id AND ta.is_active = TRUE
         WHERE d.id = $1`,
        [docId]
      );

      if (rows.length === 0) return { error: 'Document not found.', status: 404 };
      const ctx = rows[0];

      if (ctx.assigned_lead_id !== user.id) {
        return { error: 'Forbidden: this team is not assigned to you.', status: 403 };
      }
      if (ctx.team_status === 'COMPLETED') {
        return { error: 'Cannot change document status after team is marked completed.', status: 409 };
      }

      const { rows: updated } = await client.query(
        `UPDATE documents
         SET verification_status = $1,
             verified_by = $2,
             verified_at = NOW(),
             rejection_reason = $3
         WHERE id = $4
         RETURNING id, player_id, document_type, verification_status, verified_at, rejection_reason`,
        [decision.status, user.id, decision.rejectionReason, docId]
      );

      if (decision.status === 'REJECTED') {
        await client.query(`UPDATE teams SET team_status = 'ACTION_REQUIRED' WHERE id = $1`, [ctx.team_id]);
      } else if (['DRAFT', 'SUBMITTED', 'ACTION_REQUIRED'].includes(ctx.team_status)) {
        await client.query(`UPDATE teams SET team_status = 'UNDER_REVIEW' WHERE id = $1`, [ctx.team_id]);
      }

      await client.query(
        `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
         VALUES ($1, $2, 'document', $3, $4::jsonb)`,
        [
          user.id,
          decision.status === 'VERIFIED' ? 'DOCUMENT_VERIFIED' : 'DOCUMENT_REJECTED',
          docId,
          JSON.stringify({
            teamCode: ctx.team_code,
            playerCode: ctx.player_code,
            documentType: ctx.document_type,
          }),
        ]
      );

      const { rows: eligRows } = await client.query(
        `SELECT is_team_verification_complete($1) AS eligible`,
        [ctx.team_id]
      );

      return {
        document: updated[0],
        eligibleForCompletion: Boolean(eligRows[0]?.eligible),
        rejectEmail:
          decision.status === 'REJECTED'
            ? {
                to: ctx.leader_email,
                payload: {
                  leaderName: ctx.leader_name,
                  teamName: ctx.team_name || ctx.college_name,
                  teamCode: ctx.team_code,
                  reason: `${ctx.player_code} (${ctx.document_type}): ${decision.rejectionReason}`,
                },
              }
            : null,
      };
    }, env);

    if (result.error) return jsonResponse({ error: result.error }, result.status, cors);

    if (result.rejectEmail && env.gmailAppsScriptUrl && env.gmailWebhookSecret) {
      sendEmailEvent({ type: 'DOCUMENT_REJECTED', ...result.rejectEmail }, env).catch((err) =>
        console.error('Rejection email failed:', err?.message || err)
      );
    }

    return jsonResponse(
      { document: result.document, eligibleForCompletion: result.eligibleForCompletion },
      200,
      cors
    );
  }

  // ---------- POST /api/verification/teams/:id/complete ----------
  const completeMatch = path.match(/^\/api\/verification\/teams\/([^/]+)\/complete$/);
  if (completeMatch && method === 'POST') {
    const teamId = completeMatch[1];
    if (!isValidUuid(teamId)) return jsonResponse({ error: 'Invalid team ID.' }, 400, cors);

    if (user.role !== ROLES.VERIFICATION_LEAD) {
      return jsonResponse({ error: 'Forbidden: only assigned Verification Leads can complete teams.' }, 403, cors);
    }

    const result = await withTransaction(async (client) => {
      const { rows: teamRows } = await client.query(
        `SELECT
           t.id, t.team_code, t.team_name, t.college_name, t.team_status,
           tl.full_name AS leader_name, tl.email AS leader_email,
           ta.verification_lead_id AS assigned_lead_id
         FROM teams t
         JOIN profiles tl ON tl.id = t.team_leader_id
         LEFT JOIN team_assignments ta ON ta.team_id = t.id AND ta.is_active = TRUE
         WHERE t.id = $1`,
        [teamId]
      );

      if (teamRows.length === 0) return { error: 'Team not found.', status: 404 };
      const team = teamRows[0];

      if (team.assigned_lead_id !== user.id) {
        return { error: 'Forbidden: this team is not assigned to you.', status: 403 };
      }
      if (team.team_status === 'COMPLETED') {
        return { error: 'Team is already marked completed.', status: 409 };
      }

      // Database-level enforcement of the completion rule
      const { rows: checkRows } = await client.query(
        `SELECT is_team_verification_complete($1) AS is_complete`,
        [teamId]
      );
      if (!checkRows[0]?.is_complete) {
        return {
          error: 'Cannot complete team: every registered player must have BOTH NOC and Student ID marked VERIFIED.',
          status: 409,
        };
      }

      const rawToken = generateOpaqueQrToken();
      const tokenHash = hashQrToken(rawToken, env.qrTokenPepper);
      const tokenEncrypted = env.qrTokenPepper ? encryptQrToken(rawToken, env.qrTokenPepper) : null;

      await client.query(
        `INSERT INTO qr_tokens (team_id, token_hash, token_encrypted)
         VALUES ($1, $2, $3)`,
        [teamId, tokenHash, tokenEncrypted]
      );

      const { rows: updatedRows } = await client.query(
        `UPDATE teams
         SET team_status = 'COMPLETED', completed_at = NOW()
         WHERE id = $1
         RETURNING id, team_code, team_status, completed_at`,
        [teamId]
      );

      await client.query(
        `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
         VALUES ($1, 'TEAM_COMPLETED', 'team', $2, $3::jsonb)`,
        [user.id, teamId, JSON.stringify({ teamCode: team.team_code })]
      );

      return {
        team: updatedRows[0],
        email: {
          to: team.leader_email,
          payload: {
            leaderName: team.leader_name,
            teamName: team.team_name || team.college_name,
            teamCode: team.team_code,
            portalUrl: `${env.allowedOrigins[0] || ''}/team-leader/registration-details.html?id=${encodeURIComponent(team.id)}`,
          },
        },
      };
    }, env);

    if (result.error) return jsonResponse({ error: result.error }, result.status, cors);

    let emailSent = false;
    if (env.gmailAppsScriptUrl && env.gmailWebhookSecret) {
      try {
        await sendEmailEvent({ type: 'TEAM_VERIFIED_QR', ...result.email }, env);
        emailSent = true;
      } catch (err) {
        console.error('Verification QR email failed:', err?.message || err);
      }
    }

    return jsonResponse({ team: result.team, qrIssued: true, emailSent }, 200, cors);
  }

  return jsonResponse({ error: 'Verification endpoint not found' }, 404, cors);
}
