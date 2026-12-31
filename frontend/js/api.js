// Central API fetch wrapper.
// Attaches short-lived Neon Auth JWT via Authorization: Bearer <token>
// because Cloudflare Pages frontend and Neon Functions backend are cross-origin.

import { CONFIG } from './config.js';

let tokenProvider = async () => null;

export function setAuthTokenProvider(fn) {
  tokenProvider = typeof fn === 'function' ? fn : async () => null;
}

export async function apiRequest(path, options = {}) {
  const token = await tokenProvider();
  const headers = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${CONFIG.API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
