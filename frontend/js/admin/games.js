import { apiRequest } from '../api.js';
import { guardPortal, statusBadge } from '../portal.js';
import { escapeHtml, hideAlert, setButtonLoading, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const tbody = document.getElementById('games-tbody');
const form = document.getElementById('create-game-form');
const submitBtn = document.getElementById('create-game-btn');

async function loadGames() {
  const data = await apiRequest('/api/admin/games');
  if (!data.games.length) {
    tbody.innerHTML = '<tr><td class="empty-cell" colspan="5">No games added yet.</td></tr>';
    return;
  }

  tbody.innerHTML = data.games
    .map(
      (g) => `
      <tr>
        <td><strong>${escapeHtml(g.game_name)}</strong></td>
        <td>${escapeHtml(g.description || '—')}</td>
        <td>${escapeHtml(g.team_count)}</td>
        <td>${statusBadge(g.is_active ? 'ACTIVE' : 'INACTIVE')}</td>
        <td>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-action="toggle-game"
            data-game-id="${escapeHtml(g.id)}"
            data-next-active="${g.is_active ? 'false' : 'true'}"
          >${g.is_active ? 'Deactivate' : 'Activate'}</button>
        </td>
      </tr>`
    )
    .join('');
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const payload = {
    gameName: document.getElementById('game-name').value.trim(),
    description: document.getElementById('game-desc').value.trim() || null,
  };

  setButtonLoading(submitBtn, true, 'Adding...');
  try {
    await apiRequest('/api/admin/games', { method: 'POST', body: JSON.stringify(payload) });
    form.reset();
    showAlert(alertBox, 'Game added successfully.', 'success');
    await loadGames();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to add game.', 'error');
  } finally {
    setButtonLoading(submitBtn, false);
  }
});

tbody?.addEventListener('click', async (event) => {
  const btn = event.target.closest('button[data-action="toggle-game"]');
  if (!btn) return;
  hideAlert(alertBox);

  const gameId = btn.dataset.gameId;
  const isActive = btn.dataset.nextActive === 'true';
  try {
    await apiRequest(`/api/admin/games/${encodeURIComponent(gameId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
    showAlert(alertBox, `Game ${isActive ? 'activated' : 'deactivated'}.`, 'success');
    await loadGames();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to update game.', 'error');
  }
});

async function init() {
  const user = await guardPortal(['ADMIN']);
  if (!user) return;
  try {
    await loadGames();
  } catch (err) {
    showAlert(alertBox, err?.message || 'Failed to load games.', 'error');
  }
}

init();
