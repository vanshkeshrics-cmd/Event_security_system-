// SPORTIKA Auth Client (Managed Better Auth + Backend Profile RBAC)
// Communicates directly with NEON_AUTH_BASE_URL for sign-in / reset / sign-out / JWT
// and uses the short-lived EdDSA JWT (Bearer) to call the SPORTIKA backend API.

import { CONFIG } from './config.js';
import { apiRequest, setAuthTokenProvider } from './api.js';

const TOKEN_STORAGE_KEY = 'sportika_jwt';

export const PORTAL_HOME_BY_ROLE = Object.freeze({
  ADMIN: '/admin/dashboard.html',
  TEAM_LEADER: '/team-leader/dashboard.html',
  VERIFICATION_LEAD: '/verification-lead/dashboard.html',
});

function authUrl(path) {
  return `${CONFIG.NEON_AUTH_BASE_URL.replace(/\/$/, '')}${path}`;
}

export function getStoredToken() {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

async function authFetch(path, options = {}) {
  const res = await fetch(authUrl(path), {
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;
  return { ok: res.ok, status: res.status, data };
}

export async function fetchJwtToken() {
  try {
    const res = await authFetch('/token', { method: 'GET' });
    if (res.ok && res.data?.token) {
      setStoredToken(res.data.token);
      return res.data.token;
    }
    if (res.status === 401 || res.status === 403) {
      setStoredToken(null);
      return null;
    }
    return getStoredToken();
  } catch {
    return getStoredToken();
  }
}

// Keep apiRequest wired to Neon Auth JWT automatically
setAuthTokenProvider(async () => {
  const cached = getStoredToken();
  if (cached) return cached;
  return fetchJwtToken();
});

export async function signInWithEmail({ email, password, rememberMe = true }) {
  const res = await authFetch('/sign-in/email', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim().toLowerCase(), password, rememberMe }),
  });

  if (!res.ok) {
    const message = res.status === 401
      ? 'Invalid email or password.'
      : (res.data?.message || 'Unable to sign in right now. Please try again.');
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }

  const token = await fetchJwtToken();
  if (!token) {
    throw new Error('Signed in, but could not obtain a session token. Please check cookie/domain settings.');
  }
  return { user: res.data?.user || null, token };
}

export async function signOut() {
  setStoredToken(null);
  try {
    await authFetch('/sign-out', { method: 'POST', body: '{}' });
  } catch {
    // Always clear local token even if network call fails
  }
}

export async function requestPasswordReset(email) {
  const redirectTo = `${window.location.origin}/reset-password.html`;
  await authFetch('/request-password-reset', {
    method: 'POST',
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      redirectTo,
    }),
  });
  // Always succeed neutrally on the client so account existence is never revealed.
  return true;
}

export async function resetPasswordWithToken({ token, newPassword }) {
  const res = await authFetch('/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
  });

  if (!res.ok) {
    throw new Error(res.data?.message || 'This reset link is invalid or has expired.');
  }
  return res.data;
}

export async function fetchCurrentProfile() {
  return apiRequest('/api/auth/me', { method: 'GET' });
}

export async function bootstrapInitialAdmin() {
  return apiRequest('/api/auth/bootstrap-admin', { method: 'POST' });
}

export function getPortalUrlForRole(role) {
  return PORTAL_HOME_BY_ROLE[role] || null;
}
