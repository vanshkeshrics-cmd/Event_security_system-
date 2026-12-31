// Automated Gmail trigger via Google Apps Script Web App.
// Keeps sender credentials decoupled so switching from temp Gmail to official
// event Gmail only requires updating GMAIL_APPS_SCRIPT_URL & GMAIL_WEBHOOK_SECRET.

export async function sendEmailEvent({ type, to, payload }, env) {
  if (!env.gmailAppsScriptUrl || !env.gmailWebhookSecret) {
    throw new Error('Gmail Apps Script environment variables are not configured.');
  }

  const res = await fetch(env.gmailAppsScriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: env.gmailWebhookSecret,
      type,
      to,
      payload,
    }),
  });

  if (!res.ok) {
    throw new Error(`Gmail webhook request failed (${res.status})`);
  }
  return res.json();
}
