import { apiRequest } from '../api.js';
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

function renderDocCell(doc) {
  if (!doc) return '<span class="badge badge-draft">Not uploaded</span>';
  const note =
    doc.verification_status === 'REJECTED' && doc.rejection_reason
      ? `<div class="doc-cell-note">${escapeHtml(doc.rejection_reason)}</div>`
      : '';
  return `${statusBadge(doc.verification_status)} ${note}`;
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
          <td>${renderDocCell(noc)}</td>
          <td>${renderDocCell(sid)}</td>
        </tr>`;
    })
    .join('');

  if (['DRAFT', 'ACTION_REQUIRED'].includes(team.team_status)) {
    submitTeamBtn.classList.remove('hidden');
  } else {
    submitTeamBtn.classList.add('hidden');
  }

  if (team.team_status === 'COMPLETED' && team.has_qr) {
    qrPanel.innerHTML =
      '<strong>Verification complete!</strong> Your constant team QR code has been issued. Download rendering activates in Stage 8.';
  }

  container.classList.remove('hidden');
}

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
  const user = await guardPortal(['TEAM_LEADER', 'ADMIN', 'VERIFICATION_LEAD']);
  if (!user) return;
  try {
    await loadTeam();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to load team details.', 'error');
  }
}

init();
