import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessTeam, findMissingDocuments } from '../src/routes/teams.routes.js';
import { ROLES } from '../src/middleware/rbac.js';

test('canAccessTeam enforces strict RBAC and ownership', () => {
  const admin = { id: 'a1', role: ROLES.ADMIN, is_active: true };
  const owner = { id: 'u1', role: ROLES.TEAM_LEADER, is_active: true };
  const otherLeader = { id: 'u2', role: ROLES.TEAM_LEADER, is_active: true };
  const assignedLead = { id: 'v1', role: ROLES.VERIFICATION_LEAD, is_active: true };
  const otherLead = { id: 'v2', role: ROLES.VERIFICATION_LEAD, is_active: true };
  const inactiveAdmin = { id: 'a2', role: ROLES.ADMIN, is_active: false };

  assert.equal(canAccessTeam({ user: admin, teamLeaderId: 'u1', assignedLeadId: 'v1' }), true);
  assert.equal(canAccessTeam({ user: owner, teamLeaderId: 'u1', assignedLeadId: 'v1' }), true);
  assert.equal(canAccessTeam({ user: otherLeader, teamLeaderId: 'u1', assignedLeadId: 'v1' }), false);
  assert.equal(canAccessTeam({ user: assignedLead, teamLeaderId: 'u1', assignedLeadId: 'v1' }), true);
  assert.equal(canAccessTeam({ user: otherLead, teamLeaderId: 'u1', assignedLeadId: 'v1' }), false);
  assert.equal(canAccessTeam({ user: inactiveAdmin, teamLeaderId: 'u1', assignedLeadId: 'v1' }), false);
});

test('findMissingDocuments detects missing NOC or STUDENT_ID per player', () => {
  const players = [
    { id: 'p1', player_code: 'PLAYER_001' },
    { id: 'p2', player_code: 'PLAYER_002' },
  ];
  const partialDocs = [
    { player_id: 'p1', document_type: 'NOC' },
    { player_id: 'p1', document_type: 'STUDENT_ID' },
    { player_id: 'p2', document_type: 'NOC' },
  ];
  assert.deepEqual(findMissingDocuments(players, partialDocs), [
    { playerCode: 'PLAYER_002', documentType: 'STUDENT_ID' },
  ]);

  const completeDocs = [...partialDocs, { player_id: 'p2', document_type: 'STUDENT_ID' }];
  assert.deepEqual(findMissingDocuments(players, completeDocs), []);
});
