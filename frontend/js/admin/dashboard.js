import { apiRequest } from '../api.js';
import { guardPortal } from '../portal.js';
import { showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');

const setText = (id, val) => {
  const el = document.getElementById(id);
  if (el) el.textContent = String(val ?? 0);
};

async function init() {
  const user = await guardPortal(['ADMIN']);
  if (!user) return;

  try {
    const data = await apiRequest('/api/admin/dashboard');
    setText('kpi-teams', data.teams.total);
    setText('kpi-teams-sub', `Completed: ${data.teams.byStatus.COMPLETED}`);
    setText('kpi-games', data.games.active);
    setText('kpi-games-sub', `Total: ${data.games.total}`);
    setText('kpi-docs', data.documents.VERIFIED);
    setText('kpi-docs-sub', `Pending: ${data.documents.PENDING} · Rejected: ${data.documents.REJECTED}`);
    setText('kpi-present', data.attendance.present_count);
    setText('kpi-present-sub', `Absent: ${data.attendance.absent_count}`);

    setText('kpi-admins', data.usersByRole.ADMIN);
    setText('kpi-leaders', data.usersByRole.TEAM_LEADER);
    setText('kpi-leads', data.usersByRole.VERIFICATION_LEAD);
    setText(
      'kpi-review',
      (data.teams.byStatus.SUBMITTED || 0) + (data.teams.byStatus.UNDER_REVIEW || 0)
    );
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to load dashboard metrics.', 'error');
  }
}

init();
