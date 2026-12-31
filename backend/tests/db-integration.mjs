// Stage 11 live PostgreSQL integration test.
// Runs entirely inside BEGIN ... ROLLBACK so production data stays 100% untouched.
// Usage: node --env-file=.env.local backend/tests/db-integration.mjs

import assert from 'node:assert/strict';
import { getPool, closePool } from '../src/services/db.js';
import api from '../src/index.js';

const pool = getPool();
const c = await pool.connect();

async function expectFail(label, fn) {
  await c.query('SAVEPOINT sp');
  try {
    await fn();
    throw new Error(`Expected failure: ${label}`);
  } catch (err) {
    if (err.message.startsWith('Expected failure:')) throw err;
    await c.query('ROLLBACK TO SAVEPOINT sp');
    console.log(`PASS (rejected): ${label} [${err.code || 'err'}]`);
  }
}

try {
  await c.query('BEGIN');

  const g = (await c.query(`INSERT INTO games (game_name) VALUES ('__TEST_GAME__') RETURNING id`)).rows[0].id;
  const tl = (
    await c.query(
      `INSERT INTO profiles (id, full_name, email, role)
       VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Test TL', 'test-tl@example.com', 'TEAM_LEADER')
       RETURNING id`
    )
  ).rows[0].id;
  const vl = (
    await c.query(
      `INSERT INTO profiles (id, full_name, email, role)
       VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Test VL', 'test-vl@example.com', 'VERIFICATION_LEAD')
       RETURNING id`
    )
  ).rows[0].id;

  await expectFail('uppercase email in profiles', () =>
    c.query(
      `INSERT INTO profiles (id, full_name, email, role)
       VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Bad', 'BAD@EXAMPLE.COM', 'TEAM_LEADER')`
    )
  );
  await expectFail('invalid role in profiles', () =>
    c.query(
      `INSERT INTO profiles (id, full_name, email, role)
       VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Bad', 'bad2@example.com', 'HACKER')`
    )
  );

  // Explicit test code so team_code_seq is not consumed
  const t = (
    await c.query(
      `INSERT INTO teams (team_code, game_id, team_leader_id, college_name, contact_number)
       VALUES ('TEAM_TEST_999', $1, $2, 'Test College', '9999999999')
       RETURNING id`,
      [g, tl]
    )
  ).rows[0].id;

  const check0 = (await c.query(`SELECT is_team_verification_complete($1) AS ok`, [t])).rows[0].ok;
  assert.equal(check0, false);
  console.log('PASS: is_team_verification_complete (0 players) === false');

  const p1 = (
    await c.query(
      `INSERT INTO players (team_id, player_code, player_name)
       VALUES ($1, 'PLAYER_001', 'Alice Test')
       RETURNING id`,
      [t]
    )
  ).rows[0].id;

  await c.query(
    `INSERT INTO documents (player_id, document_type, drive_file_id, original_file_name, mime_type, file_size, verification_status, verified_by)
     VALUES ($1, 'NOC', 'test_drive_1', 'noc.pdf', 'application/pdf', 1024, 'VERIFIED', $2)`,
    [p1, vl]
  );
  const check1 = (await c.query(`SELECT is_team_verification_complete($1) AS ok`, [t])).rows[0].ok;
  assert.equal(check1, false);
  console.log('PASS: is_team_verification_complete (missing STUDENT_ID) === false');

  await expectFail('REJECTED doc without reason', () =>
    c.query(
      `INSERT INTO documents (player_id, document_type, drive_file_id, original_file_name, mime_type, file_size, verification_status)
       VALUES ($1, 'STUDENT_ID', 'test_drive_2', 'id.pdf', 'application/pdf', 1024, 'REJECTED')`,
      [p1]
    )
  );

  await c.query(
    `INSERT INTO documents (player_id, document_type, drive_file_id, original_file_name, mime_type, file_size, verification_status, rejection_reason, verified_by)
     VALUES ($1, 'STUDENT_ID', 'test_drive_2', 'id.pdf', 'application/pdf', 1024, 'REJECTED', 'Blurry scan', $2)`,
    [p1, vl]
  );
  const check2 = (await c.query(`SELECT is_team_verification_complete($1) AS ok`, [t])).rows[0].ok;
  assert.equal(check2, false);
  console.log('PASS: is_team_verification_complete (1 REJECTED) === false');

  await expectFail('duplicate (player_id, document_type)', () =>
    c.query(
      `INSERT INTO documents (player_id, document_type, drive_file_id, original_file_name, mime_type, file_size)
       VALUES ($1, 'NOC', 'test_drive_dup', 'noc2.pdf', 'application/pdf', 1024)`,
      [p1]
    )
  );

  await c.query(
    `UPDATE documents SET verification_status = 'PENDING', rejection_reason = NULL
     WHERE player_id = $1 AND document_type = 'STUDENT_ID'`,
    [p1]
  );
  const check3 = (await c.query(`SELECT is_team_verification_complete($1) AS ok`, [t])).rows[0].ok;
  assert.equal(check3, false);
  console.log('PASS: is_team_verification_complete (1 PENDING) === false');

  await c.query(
    `UPDATE documents SET verification_status = 'VERIFIED'
     WHERE player_id = $1 AND document_type = 'STUDENT_ID'`,
    [p1]
  );
  const check4 = (await c.query(`SELECT is_team_verification_complete($1) AS ok`, [t])).rows[0].ok;
  assert.equal(check4, true);
  console.log('PASS: is_team_verification_complete (all VERIFIED) === true');

  await c.query(`INSERT INTO qr_tokens (team_id, token_hash, token_encrypted) VALUES ($1, 'hash_1', 'enc_1')`, [t]);
  await expectFail('duplicate active qr_token per team', () =>
    c.query(`INSERT INTO qr_tokens (team_id, token_hash, token_encrypted) VALUES ($1, 'hash_2', 'enc_2')`, [t])
  );

  await c.query(
    `INSERT INTO attendance (team_id, player_id, event_session_id, attendance_status, marked_by)
     VALUES ($1, $2, 'MAIN', 'PRESENT', $3)`,
    [t, p1, vl]
  );
  await expectFail('duplicate attendance (player_id, event_session_id)', () =>
    c.query(
      `INSERT INTO attendance (team_id, player_id, event_session_id, attendance_status, marked_by)
       VALUES ($1, $2, 'MAIN', 'ABSENT', $3)`,
      [t, p1, vl]
    )
  );

  // Full API unauthenticated 401 matrix
  const dummyId = '11111111-1111-1111-1111-111111111111';
  const routes = [
    ['GET', '/api/auth/me'],
    ['POST', '/api/auth/bootstrap-admin'],
    ['GET', '/api/admin/dashboard'],
    ['GET', '/api/admin/users'],
    ['POST', '/api/admin/users'],
    ['PATCH', `/api/admin/users/${dummyId}`],
    ['GET', '/api/admin/games'],
    ['POST', '/api/admin/games'],
    ['PATCH', `/api/admin/games/${dummyId}`],
    ['GET', '/api/admin/teams'],
    ['POST', '/api/admin/assignments'],
    ['GET', '/api/admin/attendance'],
    ['GET', '/api/admin/logs'],
    ['POST', `/api/admin/teams/${dummyId}/revoke-qr`],
    ['GET', '/api/games'],
    ['GET', '/api/teams/mine'],
    ['POST', '/api/teams'],
    ['GET', `/api/teams/${dummyId}`],
    ['POST', `/api/teams/${dummyId}/submit`],
    ['GET', `/api/teams/${dummyId}/qr`],
    ['POST', `/api/players/${dummyId}/documents/NOC`],
    ['GET', `/api/documents/${dummyId}/view`],
    ['DELETE', `/api/documents/${dummyId}`],
    ['GET', '/api/verification/teams'],
    ['GET', `/api/verification/teams/${dummyId}`],
    ['PATCH', `/api/verification/documents/${dummyId}`],
    ['POST', `/api/verification/teams/${dummyId}/complete`],
    ['POST', '/api/attendance/scan'],
    ['POST', `/api/attendance/teams/${dummyId}`],
  ];

  for (const [method, path] of routes) {
    const res = await api.fetch(new Request(`http://localhost${path}`, { method }));
    assert.equal(res.status, 401, `Expected 401 for ${method} ${path}, got ${res.status}`);
  }
  console.log(`PASS: All ${routes.length}/${routes.length} protected endpoints return 401 without token`);
} finally {
  await c.query('ROLLBACK');
  c.release();
  await closePool();
  console.log('ROLLBACK complete — production DB left completely clean.');
}
