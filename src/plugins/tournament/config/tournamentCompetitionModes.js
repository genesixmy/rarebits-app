export const TOURNAMENT_COMPETITION_MODE = Object.freeze({
  INDIVIDUAL: 'individual',
  TEAM: 'team',
});

const TOURNAMENT_COMPETITION_MODE_LABELS = Object.freeze({
  [TOURNAMENT_COMPETITION_MODE.INDIVIDUAL]: 'Individual',
  [TOURNAMENT_COMPETITION_MODE.TEAM]: 'Team',
});

export const normalizeTournamentCompetitionMode = (
  value,
  fallback = TOURNAMENT_COMPETITION_MODE.INDIVIDUAL
) => {
  const normalized = String(value || '').trim().toLowerCase();
  if (Object.values(TOURNAMENT_COMPETITION_MODE).includes(normalized)) {
    return normalized;
  }
  return Object.values(TOURNAMENT_COMPETITION_MODE).includes(fallback)
    ? fallback
    : TOURNAMENT_COMPETITION_MODE.INDIVIDUAL;
};

export const getTournamentCompetitionModeLabel = (value) => (
  TOURNAMENT_COMPETITION_MODE_LABELS[
    normalizeTournamentCompetitionMode(value, TOURNAMENT_COMPETITION_MODE.INDIVIDUAL)
  ] || TOURNAMENT_COMPETITION_MODE_LABELS[TOURNAMENT_COMPETITION_MODE.INDIVIDUAL]
);
