// Shared authenticated portal guard & rendering helpers.
// IMPORTANT: This client guard is for UX only. Every API endpoint enforces RBAC on the server.

import { fetchCurrentProfile, getPortalUrlForRole, signOut } from './auth.js';
import { escapeHtml } from './ui.js';

export function statusBadge(status) {
  const safe = String(status || 'UNKNOWN');
  const cls = safe.toLowerCase().replace(/[^a-z_]/g, '');
  return `<span class="badge badge-${escapeHtml(cls)}">${escapeHtml(safe.replaceAll('_', ' '))}</span>`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

export async function guardPortal(allowedRoles) {
  const nameEl = document.getElementById('sidebar-user-name');
  const emailEl = document.getElementById('sidebar-user-email');
  const logoutBtn = document.getElementById('sidebar-logout-btn');

  logoutBtn?.addEventListener('click', async () => {
    await signOut();
    window.location.assign('/login.html');
  });

  try {
    const profileState = await fetchCurrentProfile();
    if (!profileState?.provisioned || !profileState.user) {
      window.location.assign('/login.html');
      return null;
    }

    const user = profileState.user;
    if (!allowedRoles.includes(user.role)) {
      const ownPortal = getPortalUrlForRole(user.role) || '/login.html';
      window.location.assign(ownPortal);
      return null;
    }

    if (nameEl) nameEl.textContent = user.fullName || 'User';
    if (emailEl) emailEl.textContent = user.email || '';
    return user;
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) {
      window.location.assign('/login.html');
      return null;
    }
    throw err;
  }
}
