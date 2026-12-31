import { apiRequest } from '../api.js';
import { guardPortal, statusBadge } from '../portal.js';
import { escapeHtml, hideAlert, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const tbody = document.getElementById('assignments-tbody');

let leadsCache = [];

function buildLeadOptions(selectedId) {
  const placeholder = '<option value="">Select lead...</option>';
  const opts = leadsCache
    .map(
      (l) =>
        `<option value="${escapeHtml(l.id)}" ${l.id === selectedId ? 'selected' : ''}>${escapeHtml(l.full_name)}</option>`
    )
    .join('');
  return placeholder + opts;
}

async function loadData() {
  const [teamsRes, leadsRes] = await Promise.all([
    apiRequest('/api/admin/teams'),
    apiRequest('/api/admin/users?role=VERIFICATION_LEAD'),
  ]);

  leadsCache = (leadsRes.users || []).filter((u) => u.is_active);
  if (!teamsRes.teams.length) {
    tbody.innerHTML = '<tr><td class="empty-cell" colspan="6">No teams available to assign.</td></tr>';
    return;
  }

  tbody.innerHTML = teamsRes.teams
    .map(
      (t) => `
      <tr>
        <td><span class="code-text">${escapeHtml(t.team_code)}</span></td>
        <td><strong>${escapeHtml(t.college_name)}</strong></td>
        <td>${escapeHtml(t.game_name)}</td>
        <td>${escapeHtml(t.verification_lead_name || 'Unassigned')}</td>
        <td>${statusBadge(t.team_status)}</td>
        <td>
          <div class="row-actions">
            <select class="control btn-sm" data-select-team="${escapeHtml(t.id)}" aria-label="Verification Lead for ${escapeHtml(t.team_code)}">
              ${buildLeadOptions(t.verification_lead_id)}
            </select>
            <button type="button" class="btn btn-primary btn-sm" data-action="assign" data-team-id="${escapeHtml(t.id)}">Save</button>
          </div>
        </td>
      </tr>`
    )
    .join('');
}

tbody?.addEventListener('click', async (event) => {
  const btn = event.target.closest('button[data-action="assign"]');
  if (!btn) return;
  hideAlert(alertBox);

  const teamId = btn.dataset.teamId;
  const select = tbody.querySelector(`select[data-select-team="${CSS.escape(teamId)}"]`);
  const verificationLeadId = select?.value || '';

  if (!verificationLeadId) {
    showAlert(alertBox, 'Please choose a Verification Lead first.', 'warning');
    return;
  }

  try {
    await apiRequest('/api/admin/assignments', {
      method: 'POST',
      body: JSON.stringify({ teamId, verificationLeadId }),
    });
    showAlert(alertBox, 'Team assigned successfully.', 'success');
    await loadData();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to assign team.', 'error');
  }
});

async function init() {
  const user = await guardPortal(['ADMIN']);
  if (!user) return;
  try {
    await loadData();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Failed to load assignments.', 'error');
  }
}

init();
