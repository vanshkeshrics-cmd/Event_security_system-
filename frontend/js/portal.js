// Shared authenticated portal guard & rendering helpers.
// IMPORTANT: This client guard is for UX only. Every API endpoint enforces RBAC on the server.
// Includes a 10-minute session countdown across all 3 portals (Admin, Team Leader, Verification Lead).
// Refreshing the page refreshes the auth token and resets the 10-minute timer.

import { fetchCurrentProfile, fetchJwtToken, getPortalUrlForRole, signOut } from './auth.js';
import { escapeHtml } from './ui.js';

const SESSION_DURATION_MS = 10 * 60 * 1000; // 10 minutes
const SESSION_WARNING_MS = 60 * 1000;       // warn during final 60 seconds

let timerIntervalId = null;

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

function formatCountdown(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function startSessionTimer() {
  if (timerIntervalId !== null) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }

  const sidebarFooter = document.querySelector('.sidebar-footer');
  if (!sidebarFooter) return;

  let timerBox = document.getElementById('session-timer-box');
  if (!timerBox) {
    timerBox = document.createElement('div');
    timerBox.id = 'session-timer-box';
    timerBox.className = 'session-timer';
    timerBox.setAttribute('aria-live', 'polite');

    const topRow = document.createElement('div');
    topRow.className = 'session-timer-top';

    const label = document.createElement('span');
    label.textContent = 'Session timer';

    const value = document.createElement('span');
    value.id = 'session-timer-value';
    value.className = 'session-timer-value';
    value.textContent = '10:00';

    topRow.append(label, value);

    const hint = document.createElement('div');
    hint.className = 'session-timer-hint';
    hint.textContent = 'Refresh page to reset to 10:00.';

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'btn btn-sidebar-logout btn-sm';
    refreshBtn.textContent = 'Refresh Session';
    refreshBtn.addEventListener('click', () => {
      window.location.reload();
    });

    timerBox.append(topRow, hint, refreshBtn);

    const logoutBtn = document.getElementById('sidebar-logout-btn');
    if (logoutBtn) {
      sidebarFooter.insertBefore(timerBox, logoutBtn);
    } else {
      sidebarFooter.appendChild(timerBox);
    }
  }

  const valueEl = document.getElementById('session-timer-value');
  const expiresAt = Date.now() + SESSION_DURATION_MS;
  let expiring = false;

  const tick = async () => {
    const remaining = expiresAt - Date.now();

    if (valueEl) {
      valueEl.textContent = formatCountdown(remaining);
    }

    if (remaining <= SESSION_WARNING_MS && remaining > 0) {
      timerBox.classList.add('session-timer-warn');
    } else {
      timerBox.classList.remove('session-timer-warn');
    }

    if (remaining <= 0 && !expiring) {
      expiring = true;
      clearInterval(timerIntervalId);
      timerIntervalId = null;
      await signOut();
      window.location.assign('/login.html?reason=session_expired');
    }
  };

  tick();
  timerIntervalId = setInterval(tick, 1000);

  // Immediately re-check when user returns to a backgrounded tab
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !expiring) {
      tick();
    }
  });
}

export async function guardPortal(allowedRoles) {
  const nameEl = document.getElementById('sidebar-user-name');
  const emailEl = document.getElementById('sidebar-user-email');
  const logoutBtn = document.getElementById('sidebar-logout-btn');

  logoutBtn?.addEventListener('click', async () => {
    if (timerIntervalId !== null) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    await signOut();
    window.location.assign('/login.html');
  });

  try {
    // Refresh JWT on each page load/refresh so the backend session matches the reset 10m timer
    await fetchJwtToken();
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

    startSessionTimer();
    return user;
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) {
      window.location.assign('/login.html');
      return null;
    }
    throw err;
  }
}
