import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHeadcount,
  sanitizeSessionId,
  validateAttendanceRecords,
} from '../src/routes/attendance.routes.js';

const P1 = '11111111-1111-1111-1111-111111111111';
const P2 = '22222222-2222-2222-2222-222222222222';

test('sanitizeSessionId normalizes valid IDs and rejects unsafe strings', () => {
  assert.equal(sanitizeSessionId('day-1'), 'DAY-1');
  assert.equal(sanitizeSessionId(''), 'MAIN');
  assert.equal(sanitizeSessionId('bad;drop table'), null);
});

test('validateAttendanceRecords rejects empty, invalid status, bad UUID, and duplicates', () => {
  assert.equal(validateAttendanceRecords([]).valid, false);
  assert.equal(validateAttendanceRecords([{ playerId: 'bad', status: 'PRESENT' }]).valid, false);
  assert.equal(validateAttendanceRecords([{ playerId: P1, status: 'LATE' }]).valid, false);
  assert.equal(
    validateAttendanceRecords([
      { playerId: P1, status: 'PRESENT' },
      { playerId: P1, status: 'ABSENT' },
    ]).valid,
    false
  );
  assert.equal(
    validateAttendanceRecords([
      { playerId: P1, status: 'PRESENT' },
      { playerId: P2, status: 'ABSENT' },
    ]).valid,
    true
  );
});

test('computeHeadcount tallies present and absent accurately', () => {
  assert.deepEqual(
    computeHeadcount([
      { status: 'PRESENT' },
      { status: 'PRESENT' },
      { status: 'ABSENT' },
    ]),
    { presentCount: 2, absentCount: 1, totalCount: 3 }
  );
});
