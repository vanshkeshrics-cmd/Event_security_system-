import { apiRequest } from '../api.js';
import { guardPortal, statusBadge } from '../portal.js';
import { createQrScanner, isCameraQrSupported } from '../qr.js';
import { escapeHtml, hideAlert, setButtonLoading, showAlert } from '../ui.js';

const alertBox = document.getElementById('page-alert');
const videoEl = document.getElementById('qr-video');
const startBtn = document.getElementById('start-scan-btn');
const stopBtn = document.getElementById('stop-scan-btn');
const manualForm = document.getElementById('manual-scan-form');
const tokenInput = document.getElementById('qr-token-input');
const sessionInput = document.getElementById('session-id-input');
const lookupBtn = document.getElementById('lookup-btn');

const rosterPanel = document.getElementById('roster-panel');
const rosterHeading = document.getElementById('roster-heading');
const rosterStatusBadge = document.getElementById('roster-status-badge');
const teamMeta = document.getElementById('team-meta');
const rosterTbody = document.getElementById('roster-tbody');
const headcountLabel = document.getElementById('headcount-label');
const saveBtn = document.getElementById('save-attendance-btn');

let currentUser = null;
let loadedTeam = null;
let loadedSessionId = 'MAIN';
let loadedPlayers = [];

const scanner = createQrScanner({
  videoEl,
  onDetect: async (rawToken) => {
    videoEl.classList.add('hidden');
    stopBtn.classList.add('hidden');
    startBtn.classList.remove('hidden');
    tokenInput.value = rawToken;
    await lookupByToken(rawToken);
  },
  onError: (msg) => {
    videoEl.classList.add('hidden');
    stopBtn.classList.add('hidden');
    startBtn.classList.remove('hidden');
    showAlert(alertBox, msg, 'warning');
  },
});

function updateLiveHeadcount() {
  let present = 0;
  let absent = 0;
  for (const p of loadedPlayers) {
    const selected = rosterTbody.querySelector(`input[name="att-${CSS.escape(p.id)}"]:checked`);
    if (selected?.value === 'PRESENT') present += 1;
    else if (selected?.value === 'ABSENT') absent += 1;
  }
  headcountLabel.textContent = `Present: ${present} / ${loadedPlayers.length} · Absent: ${absent}`;
}

async function lookupByToken(rawToken) {
  hideAlert(alertBox);
  const eventSessionId = sessionInput.value.trim() || 'MAIN';
  setButtonLoading(lookupBtn, true, 'Checking...');
  try {
    const data = await apiRequest('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({ qrToken: rawToken, eventSessionId }),
    });

    loadedTeam = data.team;
    loadedSessionId = data.eventSessionId;
    loadedPlayers = data.players;

    rosterHeading.textContent = `${data.team.team_code} — ${data.team.college_name}`;
    rosterStatusBadge.innerHTML = data.alreadyRecorded
      ? statusBadge('COMPLETED')
      : statusBadge('PENDING');

    teamMeta.innerHTML = `
      <div class="meta-item"><span>Team Code</span><strong>${escapeHtml(data.team.team_code)}</strong></div>
      <div class="meta-item"><span>Game</span><strong>${escapeHtml(data.team.game_name)}</strong></div>
      <div class="meta-item"><span>Session</span><strong>${escapeHtml(data.eventSessionId)}</strong></div>
      <div class="meta-item"><span>Players</span><strong>${escapeHtml(data.players.length)}</strong></div>
    `;

    const readOnly = data.alreadyRecorded || currentUser?.role !== 'VERIFICATION_LEAD';
    rosterTbody.innerHTML = data.players
      .map((p) => {
        if (readOnly) {
          return `
            <tr>
              <td><span class="code-text">${escapeHtml(p.player_code)}</span></td>
              <td><strong>${escapeHtml(p.player_name)}</strong></td>
              <td>${p.attendance_status ? statusBadge(p.attendance_status) : '<span class="badge badge-draft">Not marked</span>'}</td>
            </tr>`;
        }
        return `
          <tr>
            <td><span class="code-text">${escapeHtml(p.player_code)}</span></td>
            <td><strong>${escapeHtml(p.player_name)}</strong></td>
            <td>
              <div class="attendance-radios">
                <label><input type="radio" name="att-${escapeHtml(p.id)}" value="PRESENT" checked> Present</label>
                <label><input type="radio" name="att-${escapeHtml(p.id)}" value="ABSENT"> Absent</label>
              </div>
            </td>
          </tr>`;
      })
      .join('');

    if (readOnly) {
      saveBtn.classList.add('hidden');
      headcountLabel.textContent = `Saved Headcount — Present: ${data.presentCount} / ${data.players.length} · Absent: ${data.absentCount}`;
      if (data.alreadyRecorded) {
        showAlert(alertBox, 'Attendance has already been saved for this team and session.', 'info');
      }
    } else {
      saveBtn.classList.remove('hidden');
      updateLiveHeadcount();
    }

    rosterPanel.classList.remove('hidden');
  } catch (err) {
    rosterPanel.classList.add('hidden');
    showAlert(alertBox, err?.message || 'Unable to verify QR code.', 'error');
  } finally {
    setButtonLoading(lookupBtn, false);
  }
}

startBtn?.addEventListener('click', async () => {
  hideAlert(alertBox);
  videoEl.classList.remove('hidden');
  startBtn.classList.add('hidden');
  stopBtn.classList.remove('hidden');
  await scanner.start();
});

stopBtn?.addEventListener('click', () => {
  scanner.stop();
  videoEl.classList.add('hidden');
  stopBtn.classList.add('hidden');
  startBtn.classList.remove('hidden');
});

manualForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const rawToken = tokenInput.value.trim();
  if (!rawToken) return;
  await lookupByToken(rawToken);
});

rosterTbody?.addEventListener('change', updateLiveHeadcount);

saveBtn?.addEventListener('click', async () => {
  if (!loadedTeam) return;
  hideAlert(alertBox);

  const records = loadedPlayers.map((p) => {
    const selected = rosterTbody.querySelector(`input[name="att-${CSS.escape(p.id)}"]:checked`);
    return { playerId: p.id, status: selected?.value || '' };
  });

  if (records.some((r) => !['PRESENT', 'ABSENT'].includes(r.status))) {
    showAlert(alertBox, 'Mark every player Present or Absent before saving.', 'warning');
    return;
  }

  setButtonLoading(saveBtn, true, 'Saving...');
  try {
    const res = await apiRequest(`/api/attendance/teams/${encodeURIComponent(loadedTeam.id)}`, {
      method: 'POST',
      body: JSON.stringify({ eventSessionId: loadedSessionId, records }),
    });
    showAlert(
      alertBox,
      `Attendance saved! Final headcount — Present: ${res.presentCount}, Absent: ${res.absentCount}.`,
      'success'
    );
    await lookupByToken(tokenInput.value.trim());
  } catch (err) {
    showAlert(alertBox, err?.message || 'Unable to save attendance.', 'error');
  } finally {
    setButtonLoading(saveBtn, false);
  }
});

async function init() {
  currentUser = await guardPortal(['VERIFICATION_LEAD', 'ADMIN']);
  if (!currentUser) return;
  if (!isCameraQrSupported()) {
    startBtn.disabled = true;
    showAlert(
      alertBox,
      'This browser does not support built-in BarcodeDetector QR scanning. Use manual QR token input below (or Chrome/Edge on Android).',
      'info'
    );
  }
}

init();
