// Central environment reader (reads process.env or injected runtime env).
// Never log secret values returned by this module.

export function getEnv(runtimeEnv = process.env) {
  const maxMb = Number(runtimeEnv.MAX_DOCUMENT_SIZE_MB || 5);
  const maxPlayers = Number(runtimeEnv.MAX_PLAYERS_PER_TEAM || 20);
  const allowedOrigins = (runtimeEnv.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowedMimeTypes = (runtimeEnv.ALLOWED_MIME_TYPES || 'application/pdf,image/jpeg,image/png')
    .split(',')
    .map((m) => m.trim().toLowerCase())
    .filter(Boolean);

  const neonAuthBaseUrl = (runtimeEnv.NEON_AUTH_BASE_URL || '').trim();
  let neonAuthOrigin = '';
  if (neonAuthBaseUrl) {
    try {
      neonAuthOrigin = new URL(neonAuthBaseUrl).origin;
    } catch {
      neonAuthOrigin = '';
    }
  }

  return {
    appEnv: runtimeEnv.APP_ENV || 'development',
    allowedOrigins,
    initialAdminEmail: (runtimeEnv.INITIAL_ADMIN_EMAIL || '').trim().toLowerCase(),
    initialAdminName: (runtimeEnv.INITIAL_ADMIN_NAME || 'SPORTIKA Admin').trim(),
    databaseUrl: runtimeEnv.DATABASE_URL || '',
    databaseUrlUnpooled: runtimeEnv.DATABASE_URL_UNPOOLED || '',
    neonAuthBaseUrl,
    neonAuthOrigin,
    neonAuthJwksUrl: (runtimeEnv.NEON_AUTH_JWKS_URL || '').trim(),
    googleOauthClientId: runtimeEnv.GOOGLE_OAUTH_CLIENT_ID || '',
    googleOauthClientSecret: runtimeEnv.GOOGLE_OAUTH_CLIENT_SECRET || '',
    googleOauthRefreshToken: runtimeEnv.GOOGLE_OAUTH_REFRESH_TOKEN || '',
    googleDriveRootFolderId: runtimeEnv.GOOGLE_DRIVE_ROOT_FOLDER_ID || '',
    gmailAppsScriptUrl: runtimeEnv.GMAIL_APPS_SCRIPT_URL || '',
    gmailWebhookSecret: runtimeEnv.GMAIL_WEBHOOK_SECRET || '',
    maxDocumentSizeBytes: maxMb * 1024 * 1024,
    maxPlayersPerTeam: maxPlayers,
    allowedMimeTypes,
    defaultEventSessionId: runtimeEnv.DEFAULT_EVENT_SESSION_ID || 'MAIN',
    qrTokenPepper: runtimeEnv.QR_TOKEN_PEPPER || '',
  };
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}
