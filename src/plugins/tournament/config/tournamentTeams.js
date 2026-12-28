export const TOURNAMENT_TEAM_STATUS = Object.freeze({
  DRAFT: 'draft',
  READY: 'ready',
});

export const TOURNAMENT_TEAM_ROSTER_SIZE = 5;
export const TEAM_TOURNAMENT_FOUNDATION_NOTE = 'Team mode kini menyokong roster setup, group stage + knockout flow, dan single-elimination team bracket. Spectator khusus team masih akan disambung pada phase seterusnya.';

const TOURNAMENT_TEAM_STATUS_LABELS = Object.freeze({
  [TOURNAMENT_TEAM_STATUS.DRAFT]: 'Draft',
  [TOURNAMENT_TEAM_STATUS.READY]: 'Ready',
});

export const normalizeTournamentTeamStatus = (
  value,
  fallback = TOURNAMENT_TEAM_STATUS.DRAFT
) => {
  const normalized = String(value || '').trim().toLowerCase();
  if (Object.values(TOURNAMENT_TEAM_STATUS).includes(normalized)) {
    return normalized;
  }
  return Object.values(TOURNAMENT_TEAM_STATUS).includes(fallback)
    ? fallback
    : TOURNAMENT_TEAM_STATUS.DRAFT;
};

export const getTournamentTeamStatusLabel = (value) => (
  TOURNAMENT_TEAM_STATUS_LABELS[
    normalizeTournamentTeamStatus(value, TOURNAMENT_TEAM_STATUS.DRAFT)
  ] || TOURNAMENT_TEAM_STATUS_LABELS[TOURNAMENT_TEAM_STATUS.DRAFT]
);

export const sanitizeTournamentTeamName = (value) => (
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
);

export const normalizeTournamentTeamSeedNumber = (value) => {
  if (value === '' || value === null || value === undefined) return null;
  const parsed = Number.parseInt(value, 10);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return null;
};

export const normalizeTournamentTeamRoster = (profileIds = []) => (
  Array.from(new Set((Array.isArray(profileIds) ? profileIds : []).filter(Boolean))).slice(
    0,
    TOURNAMENT_TEAM_ROSTER_SIZE
  )
);

export const isTournamentTeamReady = (team) => (
  normalizeTournamentTeamStatus(team?.status, TOURNAMENT_TEAM_STATUS.DRAFT) === TOURNAMENT_TEAM_STATUS.READY
);
