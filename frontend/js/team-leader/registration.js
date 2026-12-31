import { apiRequest } from '../api.js';
import { guardPortal } from '../portal.js';
import { escapeHtml, hideAlert, setButtonLoading, showAlert } from '../ui.js';

const MAX_PLAYERS = 20;

const alertBox = document.getElementById('page-alert');
const gameSelect = document.getElementById('game-id');
const playerList = document.getElementById('player-list');
const playerCountEl = document.getElementById('player-count');
const maxPlayersEl = document.getElementById('max-players');
const addPlayerBtn = document.getElementById('add-player-btn');
const form = document.getElementById('registration-form');
const submitBtn = document.getElementById('submit-registration-btn');

let players = [''];

function formatCode(idx) {
  return `PLAYER_${String(idx + 1).padStart(3, '0')}`;
}

function syncPlayerNamesFromDom() {
  const inputs = playerList.querySelectorAll('input[data-player-index]');
  inputs.forEach((inp) => {
    const idx = Number(inp.dataset.playerIndex);
    if (Number.isInteger(idx) && idx >= 0 && idx < players.length) {
      players[idx] = inp.value;
    }
  });
}

function renderPlayers() {
  playerCountEl.textContent = String(players.length);
  maxPlayersEl.textContent = String(MAX_PLAYERS);
  addPlayerBtn.disabled = players.length >= MAX_PLAYERS;

  playerList.innerHTML = players
    .map(
      (name, idx) => `
      <div class="player-row">
        <span class="player-code-pill">${escapeHtml(formatCode(idx))}</span>
        <input
          type="text"
          class="control"
          data-player-index="${idx}"
          value="${escapeHtml(name)}"
          placeholder="Player ${idx + 1} full name"
          required
        >
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-action="remove-player"
          data-player-index="${idx}"
          ${players.length <= 1 ? 'disabled' : ''}
        >Remove</button>
      </div>`
    )
    .join('');
}

addPlayerBtn?.addEventListener('click', () => {
  syncPlayerNamesFromDom();
  if (players.length >= MAX_PLAYERS) return;
  players.push('');
  renderPlayers();
});

playerList?.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-action="remove-player"]');
  if (!btn || players.length <= 1) return;
  syncPlayerNamesFromDom();
  const idx = Number(btn.dataset.playerIndex);
  players.splice(idx, 1);
  renderPlayers();
});

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert(alertBox);
  syncPlayerNamesFromDom();

  const gameId = gameSelect.value.trim();
  const collegeName = document.getElementById('college-name').value.trim();
  const teamName = document.getElementById('team-name').value.trim() || null;
  const contactNumber = document.getElementById('contact-number').value.trim();
  const cleanedPlayers = players.map((p) => ({ playerName: p.trim() }));

  if (!gameId) return showAlert(alertBox, 'Please select a game.', 'error');
  if (collegeName.length < 2) return showAlert(alertBox, 'Please enter your college name.', 'error');
  if (!contactNumber) return showAlert(alertBox, 'Please enter a valid contact number.', 'error');
  if (cleanedPlayers.some((p) => p.playerName.length < 2)) {
    return showAlert(alertBox, 'Please enter a valid full name for every player.', 'error');
  }

  setButtonLoading(submitBtn, true, 'Creating team...');
  try {
    const result = await apiRequest('/api/teams', {
      method: 'POST',
      body: JSON.stringify({ gameId, collegeName, teamName, contactNumber, players: cleanedPlayers }),
    });
    window.location.assign(`/team-leader/registration-details.html?id=${encodeURIComponent(result.team.id)}`);
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to create team registration.', 'error');
    setButtonLoading(submitBtn, false);
  }
});

async function init() {
  const user = await guardPortal(['TEAM_LEADER']);
  if (!user) return;
  renderPlayers();

  try {
    const data = await apiRequest('/api/games');
    if (!data.games.length) {
      gameSelect.innerHTML = '<option value="">No active games available</option>';
      submitBtn.disabled = true;
      showAlert(alertBox, 'No active games have been published by the Admin yet.', 'warning');
      return;
    }
    gameSelect.innerHTML =
      '<option value="">Select a game...</option>' +
      data.games
        .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.game_name)}</option>`)
        .join('');
  } catch (err) {
    gameSelect.innerHTML = '<option value="">Failed to load games</option>';
    showAlert(alertBox, err?.message || 'Unable to load games.', 'error');
  }
}

init();
