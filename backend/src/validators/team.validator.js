// Team and player registration input validation helpers.

export function validateTeamInput(payload, env) {
  const errors = [];
  const collegeName = String(payload?.collegeName || '').trim();
  const contactNumber = String(payload?.contactNumber || '').trim();
  const gameId = String(payload?.gameId || '').trim();
  const players = Array.isArray(payload?.players) ? payload.players : [];

  if (!gameId) errors.push('Game selection is required.');
  if (collegeName.length < 2) errors.push('College name is required.');
  if (!/^[+\d\s\-()]{7,20}$/.test(contactNumber)) errors.push('A valid contact number is required.');
  if (players.length < 1) errors.push('At least one player is required.');
  if (players.length > env.maxPlayersPerTeam) {
    errors.push(`Maximum ${env.maxPlayersPerTeam} players allowed per team.`);
  }

  players.forEach((p, idx) => {
    const name = String(p?.playerName || '').trim();
    if (name.length < 2) errors.push(`Player ${idx + 1} name is required.`);
  });

  return { valid: errors.length === 0, errors };
}

export function formatPlayerCode(oneBasedIndex) {
  return `PLAYER_${String(oneBasedIndex).padStart(3, '0')}`;
}
