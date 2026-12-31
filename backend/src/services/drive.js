// Google Drive API service (Option A: OAuth 2.0 Refresh Token).
// IMPORTANT: Never use a Service Account with a personal @gmail.com account
// (0 GB Drive quota -> storageQuotaExceeded). Use the owning Gmail's OAuth 2.0
// refresh token with narrow scope: https://www.googleapis.com/auth/drive.file.
//
// Folder hierarchy managed by this service:
//   SPORTIKA_DOCUMENTS / TEAM_XXX / PLAYER_XXX / NOC.<ext> & STUDENT_ID.<ext>
// All folders/files stay strictly private; never return public Drive links.

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

let cachedToken = { accessToken: null, expiresAt: 0 };

export async function getAccessToken(env) {
  if (cachedToken.accessToken && Date.now() < cachedToken.expiresAt - 30_000) {
    return cachedToken.accessToken;
  }
  if (!env.googleOauthClientId || !env.googleOauthClientSecret || !env.googleOauthRefreshToken) {
    throw new Error('Google Drive OAuth environment variables are not configured.');
  }

  const body = new URLSearchParams({
    client_id: env.googleOauthClientId,
    client_secret: env.googleOauthClientSecret,
    refresh_token: env.googleOauthRefreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) {
    throw new Error(`Google OAuth token exchange failed (${res.status})`);
  }

  const data = await res.json();
  cachedToken = {
    accessToken: data.access_token,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  return cachedToken.accessToken;
}

export async function createFolder({ name, parentId }, env) {
  const token = await getAccessToken(env);
  const res = await fetch(DRIVE_FILES_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    }),
  });

  if (!res.ok) {
    throw new Error(`Google Drive createFolder failed (${res.status})`);
  }
  return res.json(); // { id, name, mimeType }
}

export async function uploadPrivateFile({ name, mimeType, bytes, parentFolderId }, env) {
  const token = await getAccessToken(env);
  const boundary = `sportika_${crypto.randomUUID().replaceAll('-', '')}`;
  const metadata = JSON.stringify({ name, parents: [parentFolderId] });

  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`
  );
  const epilogue = encoder.encode(`\r\n--${boundary}--`);

  const fileBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const body = new Uint8Array(preamble.length + fileBytes.length + epilogue.length);
  body.set(preamble, 0);
  body.set(fileBytes, preamble.length);
  body.set(epilogue, preamble.length + fileBytes.length);

  const res = await fetch(DRIVE_UPLOAD_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    throw new Error(`Google Drive upload failed (${res.status})`);
  }
  return res.json(); // { id, name, mimeType }
}

export async function downloadPrivateFile(driveFileId, env) {
  const token = await getAccessToken(env);
  const res = await fetch(`${DRIVE_FILES_URL}/${encodeURIComponent(driveFileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    throw new Error(`Google Drive download failed (${res.status})`);
  }
  return res; // Stream body straight through backend after RBAC verification
}

export async function deletePrivateFile(driveFileId, env) {
  const token = await getAccessToken(env);
  const res = await fetch(`${DRIVE_FILES_URL}/${encodeURIComponent(driveFileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok && res.status !== 404) {
    throw new Error(`Google Drive delete failed (${res.status})`);
  }
}
