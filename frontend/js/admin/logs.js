import { apiRequest } from '../api.js';
import { formatDateTime, guardPortal } from '../portal.js';
import { escapeHtml, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const tbody = document.getElementById('logs-tbody');

async function init() {
  const user = await guardPortal(['ADMIN']);
  if (!user) return;

  try {
    const data = await apiRequest('/api/admin/logs?limit=100');
    if (!data.logs.length) {
      tbody.innerHTML = '<tr><td class="empty-cell" colspan="5">No activity recorded yet.</td></tr>';
      return;
    }

    tbody.innerHTML = data.logs
      .map(
        (l) => `
        <tr>
          <td>${escapeHtml(formatDateTime(l.created_at))}</td>
          <td>${escapeHtml(l.actor_name || l.actor_email || 'System')}</td>
          <td><span class="code-text">${escapeHtml(l.action)}</span></td>
          <td>${escapeHtml(l.target_type)}</td>
          <td><span class="code-text">${escapeHtml(JSON.stringify(l.details || {}))}</span></td>
        </tr>`
      )
      .join('');
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to load activity logs.', 'error');
  }
}

init();
