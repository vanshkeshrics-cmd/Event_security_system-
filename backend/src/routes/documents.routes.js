// Private document upload, streaming view, and deletion routes (Stage 7).
// Security guarantees:
// - Never return drive_file_id or raw Google Drive URLs to the frontend.
// - Validate extension, MIME type, file size, AND magic bytes server-side.
// - Stream files through backend only after strict RBAC + ownership/assignment check.

import { jsonResponse } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { checkRateLimit } from '../middleware/rate-limit.js';
import { ROLES } from '../middleware/rbac.js';
import { query, withTransaction } from '../services/db.js';
import { createFolder, deletePrivateFile, downloadPrivateFile, uploadPrivateFile } from '../services/drive.js';
import { logActivity } from '../services/audit.js';
import { canAccessTeam } from './teams.routes.js';
import { isValidUuid } from '../validators/common.validator.js';
import { validateDocumentUpload } from '../validators/file.validator.js';

const EXTENSION_BY_MIME = Object.freeze({
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
});

export function buildSafeDownloadFilename({ teamCode, playerCode, documentType, mimeType }) {
  const safePart = (v) => String(v || '').replace(/[^A-Za-z0-9_-]/g, '');
  const ext = EXTENSION_BY_MIME[mimeType] || 'bin';
  return `${safePart(teamCode)}_${safePart(playerCode)}_${safePart(documentType)}.${ext}`;
}

export function canUploadToTeam({ user, teamLeaderId, teamStatus, existingDocStatus }) {
  if (!user || !user.is_active) return false;
  if (user.role !== ROLES.TEAM_LEADER || user.id !== teamLeaderId) return false;
  if (teamStatus === 'COMPLETED') return false;
  if (['DRAFT', 'ACTION_REQUIRED'].includes(teamStatus)) return true;
  // Allow replacing a specifically rejected document during review
  if (['SUBMITTED', 'UNDER_REVIEW'].includes(teamStatus) && existingDocStatus === 'REJECTED') return true;
  return false;
}

export function canDeleteDocument({ user, teamLeaderId, teamStatus }) {
  if (!user || !user.is_active) return false;
  if (user.role === ROLES.ADMIN) return true;
  if (user.role === ROLES.TEAM_LEADER && user.id === teamLeaderId) {
    return ['DRAFT', 'ACTION_REQUIRED'].includes(teamStatus);
  }
  return false;
}

async function ensureDriveFolders({ team, player }, env) {
  if (!env.googleDriveRootFolderId) {
    throw new Error('GOOGLE_DRIVE_ROOT_FOLDER_ID is not configured.');
  }

  let teamFolderId = team.drive_folder_id;
  if (!teamFolderId) {
    const folder = await createFolder({ name: team.team_code, parentId: env.googleDriveRootFolderId }, env);
    teamFolderId = folder.id;
    await query(`UPDATE teams SET drive_folder_id = $1 WHERE id = $2`, [teamFolderId, team.id], env);
  }

  let playerFolderId = player.drive_folder_id;
  if (!playerFolderId) {
    const folder = await createFolder({ name: player.player_code, parentId: teamFolderId }, env);
    playerFolderId = folder.id;
    await query(`UPDATE players SET drive_folder_id = $1 WHERE id = $2`, [playerFolderId, player.id], env);
  }

  return playerFolderId;
}

export async function handleDocumentsRoutes(request, url, env, cors = {}) {
  const { user, errorResponse } = await requireAuth(request, env, cors);
  if (errorResponse) return errorResponse;

  const path = url.pathname;
  const method = request.method;

  // ---------- POST /api/players/:playerId/documents/:type ----------
  const uploadMatch = path.match(/^\/api\/players\/([^/]+)\/documents\/([^/]+)$/);
  if (uploadMatch && method === 'POST') {
    const [, playerId, rawType] = uploadMatch;
    const documentType = String(rawType || '').toUpperCase();

    if (!isValidUuid(playerId)) return jsonResponse({ error: 'Invalid player ID.' }, 400, cors);
    if (!['NOC', 'STUDENT_ID'].includes(documentType)) {
      return jsonResponse({ error: 'Document type must be NOC or STUDENT_ID.' }, 400, cors);
    }

    const rate = checkRateLimit(`upload:${user.id}`, { maxRequests: 30, windowMs: 60_000 });
    if (!rate.allowed) {
      return jsonResponse(
        { error: 'Upload rate limit exceeded. Please wait a moment and try again.' },
        429,
        { ...cors, 'Retry-After': String(rate.retryAfterSec) }
      );
    }

    const { rows: rows } = await query(
      `SELECT
         p.id AS player_id,
         p.player_code,
         p.drive_folder_id AS player_drive_folder_id,
         t.id AS team_id,
         t.team_code,
         t.team_leader_id,
         t.team_status,
         t.drive_folder_id AS team_drive_folder_id,
         d.id AS existing_doc_id,
         d.drive_file_id AS existing_drive_file_id,
         d.verification_status AS existing_doc_status
       FROM players p
       JOIN teams t ON t.id = p.team_id
       LEFT JOIN documents d ON d.player_id = p.id AND d.document_type = $2
       WHERE p.id = $1`,
      [playerId, documentType],
      env
    );

    if (rows.length === 0) return jsonResponse({ error: 'Player not found.' }, 404, cors);
    const ctx = rows[0];

    if (
      !canUploadToTeam({
        user,
        teamLeaderId: ctx.team_leader_id,
        teamStatus: ctx.team_status,
        existingDocStatus: ctx.existing_doc_status,
      })
    ) {
      return jsonResponse({ error: 'Forbidden: you cannot upload this document in the current team state.' }, 403, cors);
    }

    let formData;
    try {
      formData = await request.formData();
    } catch {
      return jsonResponse({ error: 'Expected multipart/form-data file upload.' }, 400, cors);
    }

    const file = formData.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') {
      return jsonResponse({ error: 'A document file is required in the "file" field.' }, 400, cors);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const validation = validateDocumentUpload(
      {
        documentType,
        originalFileName: file.name || '',
        mimeType: file.type || '',
        bytes,
      },
      env
    );

    if (!validation.valid) {
      return jsonResponse({ error: validation.error }, 400, cors);
    }

    const playerFolderId = await ensureDriveFolders(
      {
        team: { id: ctx.team_id, team_code: ctx.team_code, drive_folder_id: ctx.team_drive_folder_id },
        player: { id: ctx.player_id, player_code: ctx.player_code, drive_folder_id: ctx.player_drive_folder_id },
      },
      env
    );

    const uploaded = await uploadPrivateFile(
      {
        name: validation.safeCanonicalName,
        mimeType: validation.mimeType,
        bytes,
        parentFolderId: playerFolderId,
      },
      env
    );

    const safeOriginalName = String(file.name || validation.safeCanonicalName)
      .replace(/[\\/\r\n\0]/g, '_')
      .slice(0, 180);

    const docRecord = await withTransaction(async (client) => {
      const { rows: upserted } = await client.query(
        `INSERT INTO documents (
           player_id, document_type, storage_provider, drive_file_id,
           original_file_name, mime_type, file_size,
           verification_status, verified_by, verified_at, rejection_reason
         )
         VALUES ($1, $2, 'GOOGLE_DRIVE', $3, $4, $5, $6, 'PENDING', NULL, NULL, NULL)
         ON CONFLICT (player_id, document_type) DO UPDATE SET
           drive_file_id = EXCLUDED.drive_file_id,
           original_file_name = EXCLUDED.original_file_name,
           mime_type = EXCLUDED.mime_type,
           file_size = EXCLUDED.file_size,
           verification_status = 'PENDING',
           verified_by = NULL,
           verified_at = NULL,
           rejection_reason = NULL,
           uploaded_at = NOW()
         RETURNING id, player_id, document_type, original_file_name, mime_type,
                   file_size, verification_status, uploaded_at`,
        [ctx.player_id, documentType, uploaded.id, safeOriginalName, validation.mimeType, validation.fileSize]
      );

      await client.query(
        `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
         VALUES ($1, 'DOCUMENT_UPLOADED', 'document', $2, $3::jsonb)`,
        [
          user.id,
          upserted[0].id,
          JSON.stringify({
            teamCode: ctx.team_code,
            playerCode: ctx.player_code,
            documentType,
            replaced: Boolean(ctx.existing_doc_id),
          }),
        ]
      );

      return upserted[0];
    }, env);

    // Clean up replaced Drive file best-effort to avoid wasting Drive storage
    if (ctx.existing_drive_file_id && ctx.existing_drive_file_id !== uploaded.id) {
      deletePrivateFile(ctx.existing_drive_file_id, env).catch((err) =>
        console.error('Old Drive file cleanup failed:', err?.message || err)
      );
    }

    return jsonResponse({ document: docRecord }, ctx.existing_doc_id ? 200 : 201, cors);
  }

  // ---------- GET /api/documents/:id/view (RBAC-protected byte stream) ----------
  const viewMatch = path.match(/^\/api\/documents\/([^/]+)\/view$/);
  if (viewMatch && method === 'GET') {
    const docId = viewMatch[1];
    if (!isValidUuid(docId)) return jsonResponse({ error: 'Invalid document ID.' }, 400, cors);

    const { rows } = await query(
      `SELECT
         d.id,
         d.document_type,
         d.drive_file_id,
         d.mime_type,
         p.player_code,
         t.team_code,
         t.team_leader_id,
         ta.verification_lead_id AS assigned_lead_id
       FROM documents d
       JOIN players p ON p.id = d.player_id
       JOIN teams t ON t.id = p.team_id
       LEFT JOIN team_assignments ta ON ta.team_id = t.id AND ta.is_active = TRUE
       WHERE d.id = $1`,
      [docId],
      env
    );

    if (rows.length === 0) return jsonResponse({ error: 'Document not found.' }, 404, cors);
    const doc = rows[0];

    if (!canAccessTeam({ user, teamLeaderId: doc.team_leader_id, assignedLeadId: doc.assigned_lead_id })) {
      return jsonResponse({ error: 'Forbidden: you do not have access to this document.' }, 403, cors);
    }

    const driveResponse = await downloadPrivateFile(doc.drive_file_id, env);
    const safeName = buildSafeDownloadFilename({
      teamCode: doc.team_code,
      playerCode: doc.player_code,
      documentType: doc.document_type,
      mimeType: doc.mime_type,
    });

    return new Response(driveResponse.body, {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': doc.mime_type,
        'Content-Disposition': `inline; filename="${safeName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  }

  // ---------- DELETE /api/documents/:id ----------
  const deleteMatch = path.match(/^\/api\/documents\/([^/]+)$/);
  if (deleteMatch && method === 'DELETE') {
    const docId = deleteMatch[1];
    if (!isValidUuid(docId)) return jsonResponse({ error: 'Invalid document ID.' }, 400, cors);

    const { rows } = await query(
      `SELECT
         d.id,
         d.document_type,
         d.drive_file_id,
         p.player_code,
         t.team_code,
         t.team_leader_id,
         t.team_status
       FROM documents d
       JOIN players p ON p.id = d.player_id
       JOIN teams t ON t.id = p.team_id
       WHERE d.id = $1`,
      [docId],
      env
    );

    if (rows.length === 0) return jsonResponse({ error: 'Document not found.' }, 404, cors);
    const doc = rows[0];

    if (!canDeleteDocument({ user, teamLeaderId: doc.team_leader_id, teamStatus: doc.team_status })) {
      return jsonResponse({ error: 'Forbidden: this document cannot be deleted right now.' }, 403, cors);
    }

    await query(`DELETE FROM documents WHERE id = $1`, [docId], env);
    await logActivity(
      {
        actorUserId: user.id,
        action: 'DOCUMENT_DELETED',
        targetType: 'document',
        targetId: docId,
        details: { teamCode: doc.team_code, playerCode: doc.player_code, documentType: doc.document_type },
      },
      env
    );

    deletePrivateFile(doc.drive_file_id, env).catch((err) =>
      console.error('Drive file delete failed:', err?.message || err)
    );

    return jsonResponse({ deleted: true }, 200, cors);
  }

  return jsonResponse({ error: 'Document endpoint not found' }, 404, cors);
}
