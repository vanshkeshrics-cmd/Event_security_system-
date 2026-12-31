import { apiRequest } from '../api.js';
import { guardPortal, statusBadge } from '../portal.js';
import { escapeHtml, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const tbody = document.getElementById('assigned-teams-tbody');

async function init() {
  const user = await guardPortal(['VERIFICATION_LEAD', 'ADMIN']);
  if (!user) return;

  try {
    const data = await apiRequest('/api/verification/teams');
    if (!data.teams.length) {
      tbody.innerHTML = '<tr><td class="empty-cell" colspan="7">No teams have been assigned to you yet.</td></tr>';
      return;
    }

    tbody.innerHTML = data.teams
      .map(
        (t) => `
        <tr>
          <td><span class="code-text">${escapeHtml(t.team_code)}</span></td>
          <td><strong>${escapeHtml(t.college_name)}</strong></td>
          <td>${escapeHtml(t.game_name)}</td>
          <td>${escapeHtml(t.player_count)}</td>
          <td>${escapeHtml(t.verified_docs)} / ${escapeHtml(t.pending_docs)} / ${escapeHtml(t.rejected_docs)}</td>
          <td>${statusBadge(t.team_status)}</td>
          <td>
            <a class="btn btn-primary btn-sm" href="/verification-lead/team-verification.html?id=${encodeURIComponent(t.id)}">Review</a>
          </td>
        </tr>`
      )
      .join('');
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to load assigned teams.', 'error');
  }
}

init();
