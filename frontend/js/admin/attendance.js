import { apiRequest } from '../api.js';
import { formatDateTime, guardPortal } from '../portal.js';
import { escapeHtml, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const tbody = document.getElementById('attendance-tbody');

async function init() {
  const user = await guardPortal(['ADMIN']);
  if (!user) return;

  try {
    const data = await apiRequest('/api/admin/attendance');
    if (!data.summary.length) {
      tbody.innerHTML = '<tr><td class="empty-cell" colspan="8">No attendance records yet.</td></tr>';
      return;
    }

    tbody.innerHTML = data.summary
      .map(
        (r) => `
        <tr>
          <td><span class="code-text">${escapeHtml(r.team_code)}</span></td>
          <td><strong>${escapeHtml(r.college_name)}</strong></td>
          <td>${escapeHtml(r.game_name)}</td>
          <td>${escapeHtml(r.event_session_id || '—')}</td>
          <td>${escapeHtml(r.total_players)}</td>
          <td>${escapeHtml(r.present_count)}</td>
          <td>${escapeHtml(r.absent_count)}</td>
          <td>${escapeHtml(formatDateTime(r.last_marked_at))}</td>
        </tr>`
      )
      .join('');
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to load attendance summary.', 'error');
  }
}

init();
