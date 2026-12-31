import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeDownloadFilename,
  canDeleteDocument,
  canUploadToTeam,
} from '../src/routes/documents.routes.js';
import { ROLES } from '../src/middleware/rbac.js';

test('buildSafeDownloadFilename generates canonical safe filename', () => {
  assert.equal(
    buildSafeDownloadFilename({
      teamCode: 'TEAM_001',
      playerCode: 'PLAYER_003',
      documentType: 'NOC',
      mimeType: 'application/pdf',
    }),
    'TEAM_001_PLAYER_003_NOC.pdf'
  );
  assert.equal(
    buildSafeDownloadFilename({
      teamCode: 'TEAM"01',
      playerCode: 'PLAYER\r\n02',
      documentType: 'STUDENT_ID',
      mimeType: 'image/jpeg',
    }),
    'TEAM01_PLAYER02_STUDENT_ID.jpg'
  );
});

test('canUploadToTeam enforces owner and team state rules', () => {
  const owner = { id: 'u1', role: ROLES.TEAM_LEADER, is_active: true };
  const other = { id: 'u2', role: ROLES.TEAM_LEADER, is_active: true };

  assert.equal(canUploadToTeam({ user: owner, teamLeaderId: 'u1', teamStatus: 'DRAFT', existingDocStatus: null }), true);
  assert.equal(canUploadToTeam({ user: owner, teamLeaderId: 'u1', teamStatus: 'ACTION_REQUIRED', existingDocStatus: 'REJECTED' }), true);
  assert.equal(canUploadToTeam({ user: owner, teamLeaderId: 'u1', teamStatus: 'UNDER_REVIEW', existingDocStatus: 'REJECTED' }), true);
  assert.equal(canUploadToTeam({ user: owner, teamLeaderId: 'u1', teamStatus: 'UNDER_REVIEW', existingDocStatus: 'VERIFIED' }), false);
  assert.equal(canUploadToTeam({ user: owner, teamLeaderId: 'u1', teamStatus: 'COMPLETED', existingDocStatus: 'VERIFIED' }), false);
  assert.equal(canUploadToTeam({ user: other, teamLeaderId: 'u1', teamStatus: 'DRAFT', existingDocStatus: null }), false);
});

test('canDeleteDocument allows owner on draft/action_required and Admin', () => {
  const admin = { id: 'a1', role: ROLES.ADMIN, is_active: true };
  const owner = { id: 'u1', role: ROLES.TEAM_LEADER, is_active: true };
  const other = { id: 'u2', role: ROLES.TEAM_LEADER, is_active: true };

  assert.equal(canDeleteDocument({ user: owner, teamLeaderId: 'u1', teamStatus: 'DRAFT' }), true);
  assert.equal(canDeleteDocument({ user: owner, teamLeaderId: 'u1', teamStatus: 'SUBMITTED' }), false);
  assert.equal(canDeleteDocument({ user: owner, teamLeaderId: 'u1', teamStatus: 'COMPLETED' }), false);
  assert.equal(canDeleteDocument({ user: other, teamLeaderId: 'u1', teamStatus: 'DRAFT' }), false);
  assert.equal(canDeleteDocument({ user: admin, teamLeaderId: 'u1', teamStatus: 'SUBMITTED' }), true);
});
