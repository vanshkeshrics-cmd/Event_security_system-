// Non-sensitive audit logger.
// Never log passwords, raw QR tokens, Student ID contents, Drive secrets, or PII dumps.

import { query } from './db.js';

export async function logActivity({ actorUserId, action, targetType, targetId = null, details = {} }, env) {
  await query(
    `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [actorUserId, action, targetType, targetId, JSON.stringify(details)],
    env
  );
}
