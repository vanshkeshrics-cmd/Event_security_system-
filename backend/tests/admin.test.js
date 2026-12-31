import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAdminUserUpdate } from '../src/routes/admin.routes.js';
import { clampPagination, isValidEmail, isValidUuid } from '../src/validators/common.validator.js';

test('isValidUuid accepts valid UUIDs and rejects bad inputs', () => {
  assert.equal(isValidUuid('11111111-1111-1111-1111-111111111111'), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(isValidUuid(''), false);
});

test('isValidEmail validates basic email format', () => {
  assert.equal(isValidEmail('lead@college.edu'), true);
  assert.equal(isValidEmail('bad-email'), false);
  assert.equal(isValidEmail('a@b'), false);
});

test('clampPagination safely clamps limits and offsets', () => {
  const url = new URL('http://localhost/api/admin/logs?limit=9999&offset=-5');
  assert.deepEqual(clampPagination(url, { defaultLimit: 50, maxLimit: 200 }), { limit: 200, offset: 0 });
});

test('validateAdminUserUpdate prevents self-lockout and invalid roles', () => {
  const selfId = '11111111-1111-1111-1111-111111111111';
  const otherId = '22222222-2222-2222-2222-222222222222';

  assert.ok(validateAdminUserUpdate({ actorId: selfId, targetId: selfId, nextActive: false }));
  assert.ok(validateAdminUserUpdate({ actorId: selfId, targetId: selfId, nextRole: 'TEAM_LEADER' }));
  assert.ok(validateAdminUserUpdate({ actorId: selfId, targetId: otherId, nextRole: 'SUPERUSER' }));
  assert.equal(validateAdminUserUpdate({ actorId: selfId, targetId: otherId, nextRole: 'VERIFICATION_LEAD', nextActive: false }), null);
});
