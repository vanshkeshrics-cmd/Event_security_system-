import { apiRequest } from '../api.js';
import { guardPortal, statusBadge } from '../portal.js';
import { escapeHtml, hideAlert, setButtonLoading, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const tbody = document.getElementById('users-tbody');
const roleFilter = document.getElementById('role-filter');
const form = document.getElementById('create-user-form');
const submitBtn = document.getElementById('create-user-btn');

let currentUser = null;

async function loadUsers() {
  const role = roleFilter.value;
  const qs = role ? `?role=${encodeURIComponent(role)}` : '';
  const data = await apiRequest(`/api/admin/users${qs}`);

  if (!data.users.length) {
    tbody.innerHTML = '<tr><td class="empty-cell" colspan="5">No users found.</td></tr>';
    return;
  }

  tbody.innerHTML = data.users
    .map((u) => {
      const isSelf = currentUser && u.id === currentUser.id;
      const toggleLabel = u.is_active ? 'Deactivate' : 'Activate';
      const nextActive = u.is_active ? 'false' : 'true';
      return `
        <tr>
          <td><strong>${escapeHtml(u.full_name)}</strong></td>
          <td>${escapeHtml(u.email)}</td>
          <td><span class="badge badge-neutral">${escapeHtml(u.role.replaceAll('_', ' '))}</span></td>
          <td>${statusBadge(u.is_active ? 'ACTIVE' : 'INACTIVE')}</td>
          <td>
            <div class="row-actions">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                data-action="toggle-active"
                data-user-id="${escapeHtml(u.id)}"
                data-next-active="${nextActive}"
                ${isSelf ? 'disabled' : ''}
              >${toggleLabel}</button>
            </div>
          </td>
        </tr>`;
    })
    .join('');
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const payload = {
    fullName: document.getElementById('user-name').value.trim(),
    email: document.getElementById('user-email').value.trim(),
    phone: document.getElementById('user-phone').value.trim() || null,
    role: document.getElementById('user-role').value,
  };

  setButtonLoading(submitBtn, true, 'Creating...');
  try {
    const res = await apiRequest('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) });
    form.reset();
    let msg = 'User profile provisioned successfully.';
    if (res.authAccountCreated) {
      msg = res.passwordResetEmailSent
        ? 'Account created & role assigned! A set-password link has been emailed to the user.'
        : 'Account created & role assigned! Ask the user to use Forgot Password on the login page to set their password.';
    }
    showAlert(alertBox, msg, 'success');
    await loadUsers();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to provision user.', 'error');
  } finally {
    setButtonLoading(submitBtn, false);
  }
});

tbody?.addEventListener('click', async (event) => {
  const btn = event.target.closest('button[data-action="toggle-active"]');
  if (!btn) return;
  hideAlert(alertBox);

  const userId = btn.dataset.userId;
  const isActive = btn.dataset.nextActive === 'true';
  try {
    await apiRequest(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
    showAlert(alertBox, `User ${isActive ? 'activated' : 'deactivated'}.`, 'success');
    await loadUsers();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to update user status.', 'error');
  }
});

roleFilter?.addEventListener('change', () => {
  loadUsers().catch((err) => showAlert(alertBox, err?.message || 'Failed to load users.', 'error'));
});

async function init() {
  currentUser = await guardPortal(['ADMIN']);
  if (!currentUser) return;
  try {
    await loadUsers();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Failed to load users.', 'error');
  }
}

init();
