import { apiRequest, openAuthenticatedDocument } from '../api.js';
import { formatDateTime, guardPortal, statusBadge } from '../portal.js';
import { escapeHtml, hideAlert, setButtonLoading, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const container = document.getElementById('verify-container');
const metaEl = document.getElementById('team-meta');
const statusBadgeEl = document.getElementById('team-status-badge');
const progressText = document.getElementById('progress-text');
const tbody = document.getElementById('verify-tbody');
const completeBtn = document.getElementById('complete-team-btn');

const params = new URLSearchParams(window.location.search);
let teamId = params.get('id');
let currentUser = null;

function renderVerifyCell(doc, teamStatus) {
  if (!doc) return '<span class="badge badge-draft">Missing</span>';

  const canReview = currentUser?.role === 'VERIFICATION_LEAD' && teamStatus !== 'COMPLETED';
  const reasonNote =
    doc.verification_status === 'REJECTED' && doc.rejection_reason
      ? `<div class="doc-cell-note">Reason: ${escapeHtml(doc.rejection_reason)}</div>`
      : '';

  const controls = canReview
    ? `<div class="row-actions">
         <button type="button" class="btn btn-primary btn-sm" data-action="verify" data-doc-id="${escapeHtml(doc.id)}">Verify</button>
       </div>
       <div class="row-actions">
         <input type="text" class="control verify-reason-input" placeholder="Rejection reason..." data-reason-for="${escapeHtml(doc.id)}">
         <button type="button" class="btn btn-secondary btn-sm" data-action="reject" data-doc-id="${escapeHtml(doc.id)}">Reject</button>
       </div>`
    : '';

  return `<div class="doc-widget">
    <div class="row-actions">
      ${statusBadge(doc.verification_status)}
      <button type="button" class="btn btn-secondary btn-sm" data-action="view" data-doc-id="${escapeHtml(doc.id)}">View File</button>
    </div>
    ${reasonNote}
    ${controls}
  </div>`;
}

async function loadTeam() {
  if (!teamId) {
    const list = await apiRequest('/api/verification/teams');
    if (!list.teams.length) {
      showAlert(alertBox, 'No teams assigned for verification yet.', 'info');
      return;
    }
    teamId = list.teams[0].id;
  }

  const data = await apiRequest(`/api/verification/teams/${encodeURIComponent(teamId)}`);
  const { team, players, progress } = data;

  document.getElementById('team-heading').textContent = `${team.team_code} — ${team.college_name}`;
  statusBadgeEl.innerHTML = statusBadge(team.team_status);
  progressText.textContent = `Verified: ${progress.verifiedDocs} / ${progress.requiredDocs} required documents`;

  metaEl.innerHTML = `
    <div class="meta-item"><span>Team Code</span><strong>${escapeHtml(team.team_code)}</strong></div>
    <div class="meta-item"><span>Game</span><strong>${escapeHtml(team.game_name)}</strong></div>
    <div class="meta-item"><span>Contact</span><strong>${escapeHtml(team.contact_number)}</strong></div>
    <div class="meta-item"><span>Submitted</span><strong>${escapeHtml(formatDateTime(team.submitted_at))}</strong></div>
  `;

  tbody.innerHTML = players
    .map((p) => {
      const noc = (p.documents || []).find((d) => d.document_type === 'NOC');
      const sid = (p.documents || []).find((d) => d.document_type === 'STUDENT_ID');
      return `
        <tr>
          <td><span class="code-text">${escapeHtml(p.player_code)}</span></td>
          <td><strong>${escapeHtml(p.player_name)}</strong></td>
          <td>${renderVerifyCell(noc, team.team_status)}</td>
          <td>${renderVerifyCell(sid, team.team_status)}</td>
        </tr>`;
    })
    .join('');

  if (currentUser?.role === 'VERIFICATION_LEAD' && team.team_status !== 'COMPLETED') {
    completeBtn.classList.remove('hidden');
    completeBtn.disabled = !progress.eligibleForCompletion;
  } else {
    completeBtn.classList.add('hidden');
  }

  container.classList.remove('hidden');
}

tbody?.addEventListener('click', async (event) => {
  const btn = event.target.closest('button[data-action]');
  if (!btn) return;
  hideAlert(alertBox);

  const action = btn.dataset.action;
  const docId = btn.dataset.docId;

  if (action === 'view') {
    setButtonLoading(btn, true, 'Opening...');
    try {
      await openAuthenticatedDocument(docId);
    } catch (err) {
      showAlert(alertBox, err?.message || 'Unable to open document.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
    return;
  }

  if (action === 'verify') {
    setButtonLoading(btn, true, 'Saving...');
    try {
      await apiRequest(`/api/verification/documents/${encodeURIComponent(docId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'VERIFIED' }),
      });
      showAlert(alertBox, 'Document marked VERIFIED.', 'success');
      await loadTeam();
    } catch (err) {
      showAlert(alertBox, err?.message || 'Unable to verify document.', 'error');
      setButtonLoading(btn, false);
    }
    return;
  }

  if (action === 'reject') {
    const input = tbody.querySelector(`input[data-reason-for="${CSS.escape(docId)}"]`);
    const rejectionReason = input?.value.trim() || '';
    if (rejectionReason.length < 3) {
      showAlert(alertBox, 'Enter a rejection reason (at least 3 characters) before rejecting.', 'warning');
      return;
    }

    setButtonLoading(btn, true, 'Rejecting...');
    try {
      await apiRequest(`/api/verification/documents/${encodeURIComponent(docId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'REJECTED', rejectionReason }),
      });
      showAlert(alertBox, 'Document marked REJECTED. Team Leader will be notified.', 'info');
      await loadTeam();
    } catch (err) {
      showAlert(alertBox, err?.message || 'Unable to reject document.', 'error');
      setButtonLoading(btn, false);
    }
  }
});

completeBtn?.addEventListener('click', async () => {
  hideAlert(alertBox);
  setButtonLoading(completeBtn, true, 'Completing...');
  try {
    const res = await apiRequest(`/api/verification/teams/${encodeURIComponent(teamId)}/complete`, {
      method: 'POST',
    });
    const emailMsg = res.emailSent
      ? ' Automated Gmail notification sent.'
      : ' (Email webhook not configured yet.)';
    showAlert(alertBox, `Team marked COMPLETED and constant QR code issued.${emailMsg}`, 'success');
    await loadTeam();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Team is not eligible for completion yet.', 'error');
    setButtonLoading(completeBtn, false);
  }
});

async function init() {
  currentUser = await guardPortal(['VERIFICATION_LEAD', 'ADMIN']);
  if (!currentUser) return;
  try {
    await loadTeam();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to load verification page.', 'error');
  }
}

init();
