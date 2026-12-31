import { apiRequest } from '../api.js';
import { guardPortal, statusBadge } from '../portal.js';
import { escapeHtml, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const tbody = document.getElementById('my-teams-tbody');

async function init() {
  const user = await guardPortal(['TEAM_LEADER']);
  if (!user) return;

  try {
    const data = await apiRequest('/api/teams/mine');
    if (!data.teams.length) {
      tbody.innerHTML =
        '<tr><td class="empty-cell" colspan="8">No teams registered yet. Click <strong>Register New Team</strong> to get started.</td></tr>';
      return;
    }

    tbody.innerHTML = data.teams
      .map((t) => {
        const required = Number(t.player_count || 0) * 2;
        return `
          <tr>
            <td><span class="code-text">${escapeHtml(t.team_code)}</span></td>
            <td>
              <strong>${escapeHtml(t.college_name)}</strong>
              ${t.team_name ? `<div class="kpi-sub">${escapeHtml(t.team_name)}</div>` : ''}
            </td>
            <td>${escapeHtml(t.game_name)}</td>
            <td>${escapeHtml(t.player_count)}</td>
            <td>${escapeHtml(t.uploaded_docs)} / ${escapeHtml(required)}</td>
            <td>${escapeHtml(t.verified_docs)} / ${escapeHtml(required)}</td>
            <td>${statusBadge(t.team_status)}</td>
            <td>
              <a class="btn btn-secondary btn-sm" href="/team-leader/registration-details.html?id=${encodeURIComponent(t.id)}">View</a>
            </td>
          </tr>`;
      })
      .join('');
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to load your teams.', 'error');
  }
}

init();
