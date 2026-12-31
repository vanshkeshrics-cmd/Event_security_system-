// Role-Based Access Control (RBAC) helpers.
// Always enforce roles on the backend — never trust client-supplied role values.

import { jsonResponse } from '../config/env.js';

export const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  TEAM_LEADER: 'TEAM_LEADER',
  VERIFICATION_LEAD: 'VERIFICATION_LEAD',
});

export function requireRole(user, allowedRoles) {
  if (!user || !user.is_active) {
    return jsonResponse({ error: 'Authentication required' }, 401);
  }
  if (!allowedRoles.includes(user.role)) {
    return jsonResponse({ error: 'Forbidden: insufficient permissions' }, 403);
  }
  return null;
}
