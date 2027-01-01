/**
 * Namma Sportika (Security) 2027 — Automated Gmail Notification Service (Google Apps Script)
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

  if (type === 'USER_INVITE') {
    var fullName = payload.fullName || 'User';
    var role = String(payload.role || '').toUpperCase();
    var loginUrl = payload.loginUrl || '';
    var forgotUrl = payload.forgotPasswordUrl || loginUrl;
    var supportEmail = payload.supportEmail || 'sportikasecurity@gmail.com';

    if (role === 'TEAM_LEADER') {
      return {
        subject: 'Namma Sportika (Security) 2027: Team Leader Portal Access & Document Upload',
        text:
          'Hello ' + fullName + ',\n\n' +
          'Your Team Leader account has been created for Namma Sportika (Security) 2027.\n\n' +
          'Next steps:\n' +
          '1. Set your own password using the password-reset link email sent separately (check Spam/Junk too), or request a fresh link here:\n' +
          '   ' + forgotUrl + '\n' +
          '2. Log in to the portal:\n' +
          '   ' + loginUrl + '\n' +
          '3. Register your college team and upload each team member\'s NOC and Student ID card (PDF, JPG, or PNG) for digital verification.\n\n' +
          'Once all players\' NOC and Student ID documents are verified digitally, your constant event-day QR code will be unlocked and emailed to you.\n\n' +
          'Need help? Reach us at ' + supportEmail + '\n\n' +
          '— Namma Sportika (Security) 2027\n' +
          'GITAM University Bangalore · Directorate of Sports (DOS)',
      };
    }

    if (role === 'VERIFICATION_LEAD') {
      return {
        subject: 'Namma Sportika (Security) 2027: Verification Lead Account Ready',
        text:
          'Hello ' + fullName + ',\n\n' +
          'Your Verification Lead account has been created for Namma Sportika (Security) 2027.\n\n' +
          'Please set your own password before logging in (replace the initial locked password using the separate password-reset email, or request a fresh link here):\n' +
          '   ' + forgotUrl + '\n\n' +
          'Portal Login:\n' +
          '   ' + loginUrl + '\n\n' +
          'Need help? Reach us at ' + supportEmail + '\n\n' +
          '— Namma Sportika (Security) 2027\n' +
          'GITAM University Bangalore · Directorate of Sports (DOS)',
      };
    }

    return {
      subject: 'Namma Sportika (Security) 2027: Account Access Ready',
      text:
        'Hello ' + fullName + ',\n\n' +
        'Your Namma Sportika (Security) 2027 account (' + role + ') has been created.\n\n' +
        'Please set your own password using the separate password-reset email (or request one here):\n' +
        '   ' + forgotUrl + '\n\n' +
        'Portal Login:\n' +
        '   ' + loginUrl + '\n\n' +
        'Need help? Reach us at ' + supportEmail + '\n\n' +
        '— Namma Sportika (Security) 2027\n' +
        'GITAM University Bangalore · Directorate of Sports (DOS)',
    };
  }

  if (type === 'TEAM_VERIFIED_QR') {
    return {
      subject: 'Namma Sportika 2027: Verification Complete — Team QR Ready',
      text:
        'Hello ' + (payload.leaderName || 'Team Leader') + ',\n\n' +
        'All NOC and Student ID documents for ' + teamName + ' have been verified digitally.\n' +
        'Your constant event-day QR code is now available in your Team Leader portal:\n' +
        (payload.portalUrl || '') + '\n\n' +
        'Keep this QR code safe for event-day attendance.\n\n' +
        '— Namma Sportika (Security) 2027\n' +
        'GITAM University Bangalore · Directorate of Sports (DOS)',
    };
  }

  if (type === 'REGISTRATION_RECEIVED') {
    return {
      subject: 'Namma Sportika 2027: Team Registration Received',
      text:
        'Hello ' + (payload.leaderName || 'Team Leader') + ',\n\n' +
        'We have received the registration for ' + teamName + '. ' +
        'You will receive another email once verification is complete.\n\n' +
        '— Namma Sportika (Security) 2027\n' +
        'GITAM University Bangalore · Directorate of Sports (DOS)',
    };
  }

  if (type === 'DOCUMENT_REJECTED') {
    return {
      subject: 'Namma Sportika 2027: Action Required — Document Rejected',
      text:
        'Hello ' + (payload.leaderName || 'Team Leader') + ',\n\n' +
        'A document for ' + teamName + ' needs to be re-uploaded.\n' +
        'Reason: ' + (payload.reason || 'Please check your Team Leader portal for details.') + '\n\n' +
        '— Namma Sportika (Security) 2027\n' +
        'GITAM University Bangalore · Directorate of Sports (DOS)',
    };
  }

  throw new Error('Unknown email event type: ' + type);
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
