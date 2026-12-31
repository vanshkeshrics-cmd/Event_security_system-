import { apiRequest, openAuthenticatedDocument } from '../api.js';
import { CONFIG } from '../config.js';
import { formatDateTime, guardPortal, statusBadge } from '../portal.js';
import { escapeHtml, hideAlert, setButtonLoading, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const container = document.getElementById('details-container');
const metaEl = document.getElementById('team-meta');
const statusBadgeEl = document.getElementById('team-status-badge');
const progressLabel = document.getElementById('docs-progress-label');
const playersTbody = document.getElementById('players-tbody');
const submitTeamBtn = document.getElementById('submit-team-btn');
const qrPanel = document.getElementById('qr-panel');

const params = new URLSearchParams(window.location.search);
let teamId = params.get('id');
let currentUser = null;
let currentTeam = null;

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function renderDocCell(player, docType, doc) {
  const isOwner = currentUser?.role === 'TEAM_LEADER' && currentUser.id === currentTeam?.team_leader_id;
  const allowUpload =
    isOwner &&
    (currentTeam.team_status === 'DRAFT' ||
      currentTeam.team_status === 'ACTION_REQUIRED' ||
      (['SUBMITTED', 'UNDER_REVIEW'].includes(currentTeam.team_status) && doc?.verification_status === 'REJECTED'));
  const allowDelete =
    doc &&
    (currentUser?.role === 'ADMIN' ||
      (isOwner && ['DRAFT', 'ACTION_REQUIRED'].includes(currentTeam.team_status)));

  const statusHtml = doc
    ? `${statusBadge(doc.verification_status)} <div class="doc-meta">${escapeHtml(formatBytes(doc.file_size))}</div>`
    : '<span class="badge badge-draft">Not uploaded</span>';

  const noteHtml =
    doc?.verification_status === 'REJECTED' && doc.rejection_reason
      ? `<div class="doc-cell-note">Reason: ${escapeHtml(doc.rejection_reason)}</div>`
      : '';

  const actions = [];
  if (doc) {
    actions.push(
      `<button type="button" class="btn btn-secondary btn-sm" data-action="view-doc" data-doc-id="${escapeHtml(doc.id)}">View</button>`
    );
  }
  if (allowDelete) {
    actions.push(
      `<button type="button" class="btn btn-secondary btn-sm" data-action="delete-doc" data-doc-id="${escapeHtml(doc.id)}">Delete</button>`
    );
  }

  const uploadHtml = allowUpload
    ? `<div class="row-actions">
         <input type="file" class="doc-file-input" accept=".pdf,.jpg,.jpeg,.png" data-file-for="${escapeHtml(player.id)}:${escapeHtml(docType)}">
         <button type="button" class="btn btn-primary btn-sm" data-action="upload-doc" data-player-id="${escapeHtml(player.id)}" data-doc-type="${escapeHtml(docType)}">${doc ? 'Replace' : 'Upload'}</button>
       </div>`
    : '';

  return `<div class="doc-widget">
    <div>${statusHtml}</div>
    ${noteHtml}
    ${actions.length ? `<div class="row-actions">${actions.join('')}</div>` : ''}
    ${uploadHtml}
  </div>`;
}

async function loadTeam() {
  if (!teamId) {
    const mine = await apiRequest('/api/teams/mine');
    if (!mine.teams.length) {
      showAlert(alertBox, 'No team registered yet. Create your team first from Register Team.', 'info');
      return;
    }
    teamId = mine.teams[0].id;
  }

  const data = await apiRequest(`/api/teams/${encodeURIComponent(teamId)}`);
  currentTeam = data.team;
  const { team, players, progress } = data;

  document.getElementById('team-heading').textContent = `${team.team_code} — ${team.college_name}`;
  statusBadgeEl.innerHTML = statusBadge(team.team_status);
  progressLabel.textContent = `Uploaded: ${progress.uploadedDocs}/${progress.requiredDocs} · Verified: ${progress.verifiedDocs}/${progress.requiredDocs}`;

  metaEl.innerHTML = `
    <div class="meta-item"><span>Team Code</span><strong>${escapeHtml(team.team_code)}</strong></div>
    <div class="meta-item"><span>Game</span><strong>${escapeHtml(team.game_name)}</strong></div>
    <div class="meta-item"><span>Contact</span><strong>${escapeHtml(team.contact_number)}</strong></div>
    <div class="meta-item"><span>Assigned Lead</span><strong>${escapeHtml(team.assigned_lead_name || 'Pending assignment')}</strong></div>
    <div class="meta-item"><span>Submitted</span><strong>${escapeHtml(formatDateTime(team.submitted_at))}</strong></div>
  `;

  playersTbody.innerHTML = players
    .map((p) => {
      const noc = (p.documents || []).find((d) => d.document_type === 'NOC');
      const sid = (p.documents || []).find((d) => d.document_type === 'STUDENT_ID');
      return `
        <tr>
          <td><span class="code-text">${escapeHtml(p.player_code)}</span></td>
          <td><strong>${escapeHtml(p.player_name)}</strong></td>
          <td>${renderDocCell(p, 'NOC', noc)}</td>
          <td>${renderDocCell(p, 'STUDENT_ID', sid)}</td>
        </tr>`;
    })
    .join('');

  if (currentUser?.role === 'TEAM_LEADER' && ['DRAFT', 'ACTION_REQUIRED'].includes(team.team_status)) {
    submitTeamBtn.classList.remove('hidden');
  } else {
    submitTeamBtn.classList.add('hidden');
  }

  if (team.team_status === 'COMPLETED' && team.has_qr) {
    try {
      const qrData = await apiRequest(`/api/teams/${encodeURIComponent(team.id)}/qr`);
      if (qrData?.qrImageDataUrl) {
        qrPanel.className = 'qr-ready-box';
        qrPanel.innerHTML = `
          <img class="qr-preview-img" src="${escapeHtml(qrData.qrImageDataUrl)}" alt="Constant QR code for ${escapeHtml(team.team_code)}">
          <strong>${escapeHtml(team.team_code)} — Verified Team QR</strong>
          <p class="kpi-sub">Keep this constant QR code safe for event-day attendance check-in.</p>
          <a class="btn btn-primary btn-sm" href="${escapeHtml(qrData.qrImageDataUrl)}" download="${escapeHtml(team.team_code)}_SPORTIKA_QR.svg">Download QR (.svg)</a>
        `;
      } else {
        qrPanel.innerHTML =
          '<strong>Verification complete!</strong> Your constant team QR has been issued. Please check your confirmation email or contact Admin if the QR image is unavailable.';
      }
    } catch {
      qrPanel.innerHTML =
        '<strong>Verification complete!</strong> Unable to load QR image right now. Please refresh or contact Admin.';
    }
  }

  container.classList.remove('hidden');
}

playersTbody?.addEventListener('click', async (event) => {
  const btn = event.target.closest('button[data-action]');
  if (!btn) return;
  hideAlert(alertBox);

  const action = btn.dataset.action;

  if (action === 'view-doc') {
    setButtonLoading(btn, true, 'Opening...');
    try {
      await openAuthenticatedDocument(btn.dataset.docId);
    } catch (err) {
      showAlert(alertBox, err?.message || 'Unable to open document.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
    return;
  }

  if (action === 'delete-doc') {
    setButtonLoading(btn, true, 'Deleting...');
    try {
      await apiRequest(`/api/documents/${encodeURIComponent(btn.dataset.docId)}`, { method: 'DELETE' });
      showAlert(alertBox, 'Document deleted.', 'info');
      await loadTeam();
    } catch (err) {
      showAlert(alertBox, err?.message || 'Unable to delete document.', 'error');
      setButtonLoading(btn, false);
    }
    return;
  }

  if (action === 'upload-doc') {
    const playerId = btn.dataset.playerId;
    const docType = btn.dataset.docType;
    const input = playersTbody.querySelector(`input[data-file-for="${CSS.escape(`${playerId}:${docType}`)}"]`);
    const file = input?.files?.[0];
    if (!file) {
      showAlert(alertBox, 'Choose a PDF, JPG, or PNG file first.', 'warning');
      return;
    }

    const maxBytes = CONFIG.MAX_DOCUMENT_SIZE_MB * 1024 * 1024;
    if (file.size > maxBytes) {
      showAlert(alertBox, `File exceeds ${CONFIG.MAX_DOCUMENT_SIZE_MB} MB limit.`, 'error');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);

    setButtonLoading(btn, true, 'Uploading...');
    try {
      await apiRequest(`/api/players/${encodeURIComponent(playerId)}/documents/${encodeURIComponent(docType)}`, {
        method: 'POST',
        body: formData,
      });
      showAlert(alertBox, `${docType.replace('_', ' ')} uploaded privately.`, 'success');
      await loadTeam();
    } catch (err) {
      showAlert(alertBox, err?.message || 'Upload failed.', 'error');
      setButtonLoading(btn, false);
    }
  }
});

submitTeamBtn?.addEventListener('click', async () => {
  hideAlert(alertBox);
  setButtonLoading(submitTeamBtn, true, 'Submitting...');
  try {
    await apiRequest(`/api/teams/${encodeURIComponent(teamId)}/submit`, { method: 'POST' });
    showAlert(alertBox, 'Team submitted for verification!', 'success');
    await loadTeam();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to submit team yet.', 'error');
  } finally {
    setButtonLoading(submitTeamBtn, false);
  }
});

async function init() {
  currentUser = await guardPortal(['TEAM_LEADER', 'ADMIN', 'VERIFICATION_LEAD']);
  if (!currentUser) return;
  try {
    await loadTeam();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to load team details.', 'error');
  }
}

init();
