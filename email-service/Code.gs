/**
 * SPORTIKA — Automated Gmail Notification Service (Google Apps Script)
 *
 * Stores WEBHOOK_SECRET in Script Properties (Project Settings -> Script Properties).
 * Do NOT hardcode secrets in this file.
 *
 * Free consumer @gmail.com daily quota: 100 email recipients / 24 hours.
 */

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    var expectedSecret = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');

    if (!expectedSecret || body.secret !== expectedSecret) {
      return jsonOut({ ok: false, error: 'Unauthorized' });
    }

    var to = String(body.to || '').trim();
    var type = String(body.type || '').trim();
    var payload = body.payload || {};

    if (!to || to.indexOf('@') === -1) {
      return jsonOut({ ok: false, error: 'Invalid recipient email' });
    }

    if (MailApp.getRemainingDailyQuota() < 1) {
      return jsonOut({ ok: false, error: 'Daily Gmail quota exhausted' });
    }

    var message = buildMessage(type, payload);
    MailApp.sendEmail({
      to: to,
      subject: message.subject,
      body: message.text,
    });

    return jsonOut({ ok: true, remainingQuota: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err.message || err) });
  }
}

function buildMessage(type, payload) {
  var teamName = payload.teamName || payload.teamCode || 'your team';

  if (type === 'TEAM_VERIFIED_QR') {
    return {
      subject: 'SPORTIKA: Verification Complete — Team QR Ready',
      text:
        'Hello ' + (payload.leaderName || 'Team Leader') + ',\n\n' +
        'All NOC and Student ID documents for ' + teamName + ' have been verified digitally.\n' +
        'Your constant event-day QR code is now available in your Team Leader portal:\n' +
        (payload.portalUrl || '') + '\n\n' +
        'Keep this QR code safe for event-day attendance.\n\n' +
        '— SPORTIKA Team',
    };
  }

  if (type === 'REGISTRATION_RECEIVED') {
    return {
      subject: 'SPORTIKA: Team Registration Received',
      text:
        'Hello ' + (payload.leaderName || 'Team Leader') + ',\n\n' +
        'We have received the registration for ' + teamName + '. ' +
        'You will receive another email once verification is complete.\n\n' +
        '— SPORTIKA Team',
    };
  }

  if (type === 'DOCUMENT_REJECTED') {
    return {
      subject: 'SPORTIKA: Action Required — Document Rejected',
      text:
        'Hello ' + (payload.leaderName || 'Team Leader') + ',\n\n' +
        'A document for ' + teamName + ' needs to be re-uploaded.\n' +
        'Reason: ' + (payload.reason || 'Please check your Team Leader portal for details.') + '\n\n' +
        '— SPORTIKA Team',
    };
  }

  throw new Error('Unknown email event type: ' + type);
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
