// Admin portal routes — strictly ADMIN role required on every endpoint.
// Never trust client-supplied actor IDs; always derive actor from verified JWT profile.

import { randomBytes } from 'node:crypto';
import { jsonResponse } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole, ROLES } from '../middleware/rbac.js';
import { query, withTransaction } from '../services/db.js';
import { logActivity } from '../services/audit.js';
import { sendEmailEvent } from '../services/email.js';
import { encryptQrToken, generateOpaqueQrToken, hashQrToken } from '../services/qr.js';
import { isValidEmail, isValidUuid, readJsonBody } from '../validators/common.validator.js';

const VALID_ROLES = Object.values(ROLES);

export function validateAdminUserUpdate({ actorId, targetId, nextRole, nextActive }) {
  if (actorId === targetId) {
    if (nextActive === false) {
      return 'You cannot deactivate your own Admin account.';
    }
    if (nextRole !== undefined && nextRole !== ROLES.ADMIN) {
      return 'You cannot remove your own Admin role.';
    }
  }
  if (nextRole !== undefined && !VALID_ROLES.includes(nextRole)) {
    return 'Invalid role specified.';
  }
  return null;
}

export async function handleAdminRoutes(request, url, env, cors = {}) {
  const { user, errorResponse } = await requireAuth(request, env, cors);
  if (errorResponse) return errorResponse;

  const roleError = requireRole(user, [ROLES.ADMIN]);
  if (roleError) return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403, cors);

  const path = url.pathname;
  const method = request.method;

  // ---------- Dashboard Summary ----------
  if (path === '/api/admin/dashboard' && method === 'GET') {
    const [usersRes, gamesRes, teamsRes, docsRes, attendanceRes] = await Promise.all([
      query(`SELECT role, COUNT(*)::int AS count FROM profiles WHERE is_active = TRUE GROUP BY role`, [], env),
      query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE is_active)::int AS active FROM games`, [], env),
      query(`SELECT team_status, COUNT(*)::int AS count FROM teams GROUP BY team_status`, [], env),
      query(`SELECT verification_status, COUNT(*)::int AS count FROM documents GROUP BY verification_status`, [], env),
      query(
        `SELECT
           COUNT(*)::int AS total_records,
           COUNT(*) FILTER (WHERE attendance_status = 'PRESENT')::int AS present_count,
           COUNT(*) FILTER (WHERE attendance_status = 'ABSENT')::int AS absent_count
         FROM attendance`,
        [],
        env
      ),
    ]);

    const usersByRole = { ADMIN: 0, TEAM_LEADER: 0, VERIFICATION_LEAD: 0 };
    for (const row of usersRes.rows) usersByRole[row.role] = row.count;

    const teamsByStatus = { DRAFT: 0, SUBMITTED: 0, UNDER_REVIEW: 0, ACTION_REQUIRED: 0, COMPLETED: 0 };
    let totalTeams = 0;
    for (const row of teamsRes.rows) {
      teamsByStatus[row.team_status] = row.count;
      totalTeams += row.count;
    }

    const docsByStatus = { PENDING: 0, VERIFIED: 0, REJECTED: 0 };
    for (const row of docsRes.rows) docsByStatus[row.verification_status] = row.count;

    return jsonResponse(
      {
        usersByRole,
        games: gamesRes.rows[0],
        teams: { total: totalTeams, byStatus: teamsByStatus },
        documents: docsByStatus,
        attendance: attendanceRes.rows[0],
      },
      200,
      cors
    );
  }

  // ---------- Users ----------
  if (path === '/api/admin/users' && method === 'GET') {
    const roleFilter = (url.searchParams.get('role') || '').trim().toUpperCase();
    const params = [];
    let whereSql = '';
    if (roleFilter) {
      if (!VALID_ROLES.includes(roleFilter)) {
        return jsonResponse({ error: 'Invalid role filter.' }, 400, cors);
      }
      params.push(roleFilter);
      whereSql = 'WHERE role = $1';
    }

    const { rows } = await query(
      `SELECT id, full_name, email, role, phone, is_active, created_at, updated_at
       FROM profiles
       ${whereSql}
       ORDER BY created_at DESC`,
      params,
      env
    );
    return jsonResponse({ users: rows }, 200, cors);
  }

  if (path === '/api/admin/users' && method === 'POST') {
    const { data, error } = await readJsonBody(request);
    if (error) return jsonResponse({ error }, 400, cors);

    const email = String(data?.email || '').trim().toLowerCase();
    const fullName = String(data?.fullName || '').trim();
    const role = String(data?.role || '').trim().toUpperCase();
    const phone = data?.phone ? String(data.phone).trim() : null;

    if (!isValidEmail(email)) return jsonResponse({ error: 'A valid email address is required.' }, 400, cors);
    if (!VALID_ROLES.includes(role)) return jsonResponse({ error: 'Valid role is required.' }, 400, cors);
    if (fullName.length < 2) return jsonResponse({ error: 'Full name is required.' }, 400, cors);

    const { rows: authRows } = await query(
      `SELECT id, name, email FROM neon_auth."user" WHERE LOWER(email) = $1 LIMIT 1`,
      [email],
      env
    );

    let authUserId = authRows[0]?.id || null;
    let authAccountCreated = false;
    let passwordResetEmailSent = false;

    if (!authUserId) {
      if (!env.neonAuthBaseUrl) {
        return jsonResponse({ error: 'Neon Auth URL is not configured on the backend.' }, 500, cors);
      }

      const authBase = env.neonAuthBaseUrl.replace(/\/$/, '');
      const trustedOrigin = env.allowedOrigins[0] || env.neonAuthOrigin;
      const randomTempPassword = `${randomBytes(24).toString('base64url')}!A1`;

      const signupRes = await fetch(`${authBase}/sign-up/email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(trustedOrigin ? { Origin: trustedOrigin } : {}),
        },
        body: JSON.stringify({
          name: fullName,
          email,
          password: randomTempPassword,
          rememberMe: false,
        }),
      });

      const signupData = await signupRes.json().catch(() => null);
      if (!signupRes.ok || !signupData?.user?.id) {
        const msg = signupData?.message || `Unable to create Neon Auth account (${signupRes.status}).`;
        return jsonResponse({ error: msg }, signupRes.status >= 400 ? signupRes.status : 502, cors);
      }

      authUserId = signupData.user.id;
      authAccountCreated = true;

      // Send a secure Set-Your-Password link via Neon Auth (user chooses their own password)
      const resetRedirect = trustedOrigin ? `${trustedOrigin.replace(/\/$/, '')}/reset-password` : undefined;
      try {
        const resetRes = await fetch(`${authBase}/request-password-reset`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(trustedOrigin ? { Origin: trustedOrigin } : {}),
          },
          body: JSON.stringify({
            email,
            ...(resetRedirect ? { redirectTo: resetRedirect } : {}),
          }),
        });
        passwordResetEmailSent = resetRes.ok;
      } catch (err) {
        console.error('Set-password email failed:', err?.message || err);
      }
    }

    const { rows } = await query(
      `INSERT INTO profiles (id, full_name, email, role, phone, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       ON CONFLICT (id) DO NOTHING
       RETURNING id, full_name, email, role, phone, is_active, created_at`,
      [authUserId, fullName, email, role, phone],
      env
    );

    if (rows.length === 0) {
      return jsonResponse({ error: 'A profile already exists for this user.' }, 409, cors);
    }

    await logActivity(
      {
        actorUserId: user.id,
        action: 'USER_PROVISIONED',
        targetType: 'profile',
        targetId: rows[0].id,
        details: { role, authAccountCreated },
      },
      env
    );

    // Automatically send role-specific welcome email via Gmail Apps Script
    let welcomeEmailSent = false;
    if (env.gmailAppsScriptUrl && env.gmailWebhookSecret) {
      const portalOrigin = (env.allowedOrigins[0] || '').replace(/\/$/, '');
      try {
        const emailRes = await sendEmailEvent(
          {
            type: 'USER_INVITE',
            to: email,
            payload: {
              fullName,
              role,
              loginUrl: portalOrigin ? `${portalOrigin}/login` : '',
              forgotPasswordUrl: portalOrigin ? `${portalOrigin}/forgot-password` : '',
              supportEmail: 'sportikasecurity@gmail.com',
            },
          },
          env
        );
        welcomeEmailSent = Boolean(emailRes?.ok);
      } catch (err) {
        console.error('Role invite email failed:', err?.message || err);
      }
    }

    return jsonResponse(
      { user: rows[0], authAccountCreated, passwordResetEmailSent, welcomeEmailSent },
      201,
      cors
    );
  }

  const userMatch = path.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (userMatch && method === 'PATCH') {
    const targetId = userMatch[1];
    if (!isValidUuid(targetId)) return jsonResponse({ error: 'Invalid user ID.' }, 400, cors);

    const { data, error } = await readJsonBody(request);
    if (error) return jsonResponse({ error }, 400, cors);

    const nextRole = data?.role !== undefined ? String(data.role).trim().toUpperCase() : undefined;
    const nextActive = typeof data?.isActive === 'boolean' ? data.isActive : undefined;
    const nextName = data?.fullName !== undefined ? String(data.fullName).trim() : undefined;
    const nextPhone = data?.phone !== undefined ? (data.phone ? String(data.phone).trim() : null) : undefined;

    const guardError = validateAdminUserUpdate({ actorId: user.id, targetId, nextRole, nextActive });
    if (guardError) return jsonResponse({ error: guardError }, 400, cors);
    if (nextName !== undefined && nextName.length < 2) {
      return jsonResponse({ error: 'Full name must be at least 2 characters.' }, 400, cors);
    }

    const sets = [];
    const params = [];
    if (nextRole !== undefined) {
      params.push(nextRole);
      sets.push(`role = $${params.length}`);
    }
    if (nextActive !== undefined) {
      params.push(nextActive);
      sets.push(`is_active = $${params.length}`);
    }
    if (nextName !== undefined) {
      params.push(nextName);
      sets.push(`full_name = $${params.length}`);
    }
    if (nextPhone !== undefined) {
      params.push(nextPhone);
      sets.push(`phone = $${params.length}`);
    }
    if (sets.length === 0) return jsonResponse({ error: 'No valid fields provided to update.' }, 400, cors);

    params.push(targetId);
    const { rows } = await query(
      `UPDATE profiles SET ${sets.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, full_name, email, role, phone, is_active, updated_at`,
      params,
      env
    );
    if (rows.length === 0) return jsonResponse({ error: 'User not found.' }, 404, cors);

    await logActivity(
      {
        actorUserId: user.id,
        action: 'USER_UPDATED',
        targetType: 'profile',
        targetId,
        details: {
          ...(nextRole !== undefined ? { role: nextRole } : {}),
          ...(nextActive !== undefined ? { isActive: nextActive } : {}),
        },
      },
      env
    );

    return jsonResponse({ user: rows[0] }, 200, cors);
  }

  // ---------- Games ----------
  if (path === '/api/admin/games' && method === 'GET') {
    const { rows } = await query(
      `SELECT g.id, g.game_name, g.description, g.is_active, g.created_at, g.updated_at,
              COUNT(t.id)::int AS team_count
       FROM games g
       LEFT JOIN teams t ON t.game_id = g.id
       GROUP BY g.id
       ORDER BY g.game_name ASC`,
      [],
      env
    );
    return jsonResponse({ games: rows }, 200, cors);
  }

  if (path === '/api/admin/games' && method === 'POST') {
    const { data, error } = await readJsonBody(request);
    if (error) return jsonResponse({ error }, 400, cors);

    const gameName = String(data?.gameName || '').trim();
    const description = data?.description ? String(data.description).trim() : null;
    if (gameName.length < 2) return jsonResponse({ error: 'Game name is required.' }, 400, cors);

    try {
      const { rows } = await query(
        `INSERT INTO games (game_name, description, is_active)
         VALUES ($1, $2, TRUE)
         RETURNING id, game_name, description, is_active, created_at`,
        [gameName, description],
        env
      );

      await logActivity(
        {
          actorUserId: user.id,
          action: 'GAME_CREATED',
          targetType: 'game',
          targetId: rows[0].id,
          details: { gameName },
        },
        env
      );

      return jsonResponse({ game: rows[0] }, 201, cors);
    } catch (err) {
      if (err?.code === '23505') {
        return jsonResponse({ error: 'A game with that name already exists.' }, 409, cors);
      }
      throw err;
    }
  }

  const gameMatch = path.match(/^\/api\/admin\/games\/([^/]+)$/);
  if (gameMatch && method === 'PATCH') {
    const gameId = gameMatch[1];
    if (!isValidUuid(gameId)) return jsonResponse({ error: 'Invalid game ID.' }, 400, cors);

    const { data, error } = await readJsonBody(request);
    if (error) return jsonResponse({ error }, 400, cors);

    const sets = [];
    const params = [];
    if (data?.gameName !== undefined) {
      const name = String(data.gameName).trim();
      if (name.length < 2) return jsonResponse({ error: 'Game name must be at least 2 characters.' }, 400, cors);
      params.push(name);
      sets.push(`game_name = $${params.length}`);
    }
    if (data?.description !== undefined) {
      params.push(data.description ? String(data.description).trim() : null);
      sets.push(`description = $${params.length}`);
    }
    if (typeof data?.isActive === 'boolean') {
      params.push(data.isActive);
      sets.push(`is_active = $${params.length}`);
    }
    if (sets.length === 0) return jsonResponse({ error: 'No valid fields provided to update.' }, 400, cors);

    params.push(gameId);
    try {
      const { rows } = await query(
        `UPDATE games SET ${sets.join(', ')}
         WHERE id = $${params.length}
         RETURNING id, game_name, description, is_active, updated_at`,
        params,
        env
      );
      if (rows.length === 0) return jsonResponse({ error: 'Game not found.' }, 404, cors);

      await logActivity(
        {
          actorUserId: user.id,
          action: 'GAME_UPDATED',
          targetType: 'game',
          targetId: gameId,
          details: { isActive: rows[0].is_active },
        },
        env
      );

      return jsonResponse({ game: rows[0] }, 200, cors);
    } catch (err) {
      if (err?.code === '23505') {
        return jsonResponse({ error: 'A game with that name already exists.' }, 409, cors);
      }
      throw err;
    }
  }

  // ---------- Teams Overview ----------
  if (path === '/api/admin/teams' && method === 'GET') {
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
         tl.full_name AS leader_name,
         tl.email AS leader_email,
         vl.id AS verification_lead_id,
         vl.full_name AS verification_lead_name,
         (SELECT COUNT(*)::int FROM players p WHERE p.team_id = t.id) AS player_count,
         (SELECT COUNT(*)::int FROM documents d JOIN players p ON p.id = d.player_id
           WHERE p.team_id = t.id AND d.verification_status = 'VERIFIED') AS verified_docs,
         (SELECT COUNT(*)::int FROM documents d JOIN players p ON p.id = d.player_id
           WHERE p.team_id = t.id AND d.verification_status = 'PENDING') AS pending_docs,
         (SELECT COUNT(*)::int FROM documents d JOIN players p ON p.id = d.player_id
           WHERE p.team_id = t.id AND d.verification_status = 'REJECTED') AS rejected_docs
       FROM teams t
       JOIN games g ON g.id = t.game_id
       JOIN profiles tl ON tl.id = t.team_leader_id
       LEFT JOIN team_assignments ta ON ta.team_id = t.id AND ta.is_active = TRUE
       LEFT JOIN profiles vl ON vl.id = ta.verification_lead_id
       ORDER BY t.created_at DESC`,
      [],
      env
    );
    return jsonResponse({ teams: rows }, 200, cors);
  }

  // ---------- Team -> Verification Lead Assignment ----------
  if (path === '/api/admin/assignments' && method === 'POST') {
    const { data, error } = await readJsonBody(request);
    if (error) return jsonResponse({ error }, 400, cors);

    const teamId = String(data?.teamId || '').trim();
    const verificationLeadId = String(data?.verificationLeadId || '').trim();
    if (!isValidUuid(teamId) || !isValidUuid(verificationLeadId)) {
      return jsonResponse({ error: 'Valid teamId and verificationLeadId are required.' }, 400, cors);
    }

    const result = await withTransaction(async (client) => {
      const { rows: leadRows } = await client.query(
        `SELECT id, full_name FROM profiles
         WHERE id = $1 AND role = 'VERIFICATION_LEAD' AND is_active = TRUE`,
        [verificationLeadId]
      );
      if (leadRows.length === 0) {
        return { error: 'Selected Verification Lead was not found or is inactive.', status: 400 };
      }

      const { rows: teamRows } = await client.query(
        `SELECT id, team_code, team_status FROM teams WHERE id = $1`,
        [teamId]
      );
      if (teamRows.length === 0) {
        return { error: 'Team not found.', status: 404 };
      }

      await client.query(
        `UPDATE team_assignments SET is_active = FALSE WHERE team_id = $1 AND is_active = TRUE`,
        [teamId]
      );

      const { rows: assignmentRows } = await client.query(
        `INSERT INTO team_assignments (team_id, verification_lead_id, assigned_by, is_active)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id, team_id, verification_lead_id, assigned_by, assigned_at`,
        [teamId, verificationLeadId, user.id]
      );

      if (teamRows[0].team_status === 'SUBMITTED') {
        await client.query(`UPDATE teams SET team_status = 'UNDER_REVIEW' WHERE id = $1`, [teamId]);
      }

      await client.query(
        `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
         VALUES ($1, 'TEAM_ASSIGNED', 'team', $2, $3::jsonb)`,
        [
          user.id,
          teamId,
          JSON.stringify({ teamCode: teamRows[0].team_code, verificationLeadId }),
        ]
      );

      return { assignment: assignmentRows[0], leadName: leadRows[0].full_name };
    }, env);

    if (result.error) return jsonResponse({ error: result.error }, result.status, cors);
    return jsonResponse({ assignment: result.assignment, leadName: result.leadName }, 201, cors);
  }

  // ---------- Attendance Summary ----------
  if (path === '/api/admin/attendance' && method === 'GET') {
    const { rows } = await query(
      `SELECT
         t.id AS team_id,
         t.team_code,
         t.college_name,
         t.team_name,
         g.game_name,
         a.event_session_id,
         (SELECT COUNT(*)::int FROM players p WHERE p.team_id = t.id) AS total_players,
         COUNT(a.id) FILTER (WHERE a.attendance_status = 'PRESENT')::int AS present_count,
         COUNT(a.id) FILTER (WHERE a.attendance_status = 'ABSENT')::int AS absent_count,
         MAX(a.marked_at) AS last_marked_at
       FROM teams t
       JOIN games g ON g.id = t.game_id
       LEFT JOIN attendance a ON a.team_id = t.id
       GROUP BY t.id, g.game_name, a.event_session_id
       ORDER BY t.team_code ASC`,
      [],
      env
    );
    return jsonResponse({ summary: rows }, 200, cors);
  }

  // ---------- Emergency Revoke & Reissue Constant QR ----------
  const revokeQrMatch = path.match(/^\/api\/admin\/teams\/([^/]+)\/revoke-qr$/);
  if (revokeQrMatch && method === 'POST') {
    const teamId = revokeQrMatch[1];
    if (!isValidUuid(teamId)) return jsonResponse({ error: 'Invalid team ID.' }, 400, cors);

    const rawToken = generateOpaqueQrToken();
    const tokenHash = hashQrToken(rawToken, env.qrTokenPepper);
    const tokenEncrypted = env.qrTokenPepper ? encryptQrToken(rawToken, env.qrTokenPepper) : null;

    const result = await withTransaction(async (client) => {
      const { rows: teamRows } = await client.query(
        `SELECT id, team_code, team_status FROM teams WHERE id = $1`,
        [teamId]
      );
      if (teamRows.length === 0) return { error: 'Team not found.', status: 404 };
      if (teamRows[0].team_status !== 'COMPLETED') {
        return { error: 'Cannot reissue QR for an incomplete team.', status: 409 };
      }

      await client.query(
        `UPDATE qr_tokens SET revoked_at = NOW() WHERE team_id = $1 AND revoked_at IS NULL`,
        [teamId]
      );

      await client.query(
        `INSERT INTO qr_tokens (team_id, token_hash, token_encrypted) VALUES ($1, $2, $3)`,
        [teamId, tokenHash, tokenEncrypted]
      );

      await client.query(
        `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
         VALUES ($1, 'QR_REISSUED', 'team', $2, $3::jsonb)`,
        [user.id, teamId, JSON.stringify({ teamCode: teamRows[0].team_code })]
      );

      return { teamCode: teamRows[0].team_code };
    }, env);

    if (result.error) return jsonResponse({ error: result.error }, result.status, cors);
    // Raw token returned ONLY once; DB stores hash only.
    return jsonResponse({ teamId, teamCode: result.teamCode, qrToken: rawToken }, 200, cors);
  }

  return jsonResponse({ error: 'Admin endpoint not found' }, 404, cors);
}
