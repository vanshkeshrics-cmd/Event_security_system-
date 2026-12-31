// Auth helpers: login, logout, password reset, and role-based portal redirects (Stage 2 & 4).

export const PORTAL_HOME_BY_ROLE = Object.freeze({
  ADMIN: '/admin/dashboard.html',
  TEAM_LEADER: '/team-leader/dashboard.html',
  VERIFICATION_LEAD: '/verification-lead/dashboard.html',
});
