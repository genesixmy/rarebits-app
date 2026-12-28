export const TOURNAMENT_PLAYER_DATE_FILTER = Object.freeze({
  ALL: 'all',
  LAST_30_DAYS: '30d',
  LAST_90_DAYS: '90d',
  YEAR_TO_DATE: 'ytd',
});

export const PLAYER_DATE_FILTER_DEFINITIONS = Object.freeze([
  {
    value: TOURNAMENT_PLAYER_DATE_FILTER.ALL,
    label: 'All Time',
  },
  {
    value: TOURNAMENT_PLAYER_DATE_FILTER.LAST_30_DAYS,
    label: '30 Days',
  },
  {
    value: TOURNAMENT_PLAYER_DATE_FILTER.LAST_90_DAYS,
    label: '90 Days',
  },
  {
    value: TOURNAMENT_PLAYER_DATE_FILTER.YEAR_TO_DATE,
    label: 'YTD',
  },
]);

export const normalizeTournamentPlayerDateFilter = (
  value,
  fallback = TOURNAMENT_PLAYER_DATE_FILTER.ALL
) => {
  const normalized = String(value || '').trim().toLowerCase();
  if (PLAYER_DATE_FILTER_DEFINITIONS.some((definition) => definition.value === normalized)) {
    return normalized;
  }
  return PLAYER_DATE_FILTER_DEFINITIONS.some((definition) => definition.value === fallback)
    ? fallback
    : TOURNAMENT_PLAYER_DATE_FILTER.ALL;
};

const toTimestamp = (value) => {
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

const resolveDateFilterCutoff = (dateFilter) => {
  const now = new Date();
  const normalizedDateFilter = normalizeTournamentPlayerDateFilter(dateFilter);

  if (normalizedDateFilter === TOURNAMENT_PLAYER_DATE_FILTER.LAST_30_DAYS) {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - 30);
    return cutoff.getTime();
  }

  if (normalizedDateFilter === TOURNAMENT_PLAYER_DATE_FILTER.LAST_90_DAYS) {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - 90);
    return cutoff.getTime();
  }

  if (normalizedDateFilter === TOURNAMENT_PLAYER_DATE_FILTER.YEAR_TO_DATE) {
    return new Date(now.getFullYear(), 0, 1).getTime();
  }

  return 0;
};

const resolveHistoryEntryTimestamp = (entry) => (
  toTimestamp(
    entry?.joined_at
    || entry?.created_at
    || entry?.event_date
    || entry?.latest_run_completed_at
  )
);

const resolveBadgeTimestamp = (badge) => (
  toTimestamp(
    badge?.unlocked_at
    || badge?.created_at
  )
);

export const filterTournamentPlayerHistoryByDateFilter = ({
  history = [],
  dateFilter = TOURNAMENT_PLAYER_DATE_FILTER.ALL,
}) => {
  const normalizedDateFilter = normalizeTournamentPlayerDateFilter(dateFilter);
  if (normalizedDateFilter === TOURNAMENT_PLAYER_DATE_FILTER.ALL) {
    return Array.isArray(history) ? history : [];
  }

  const cutoffTimestamp = resolveDateFilterCutoff(normalizedDateFilter);
  return (Array.isArray(history) ? history : []).filter((entry) => (
    resolveHistoryEntryTimestamp(entry) >= cutoffTimestamp
  ));
};

export const filterTournamentPlayerBadgesByDateFilter = ({
  badges = [],
  dateFilter = TOURNAMENT_PLAYER_DATE_FILTER.ALL,
}) => {
  const normalizedDateFilter = normalizeTournamentPlayerDateFilter(dateFilter);
  if (normalizedDateFilter === TOURNAMENT_PLAYER_DATE_FILTER.ALL) {
    return Array.isArray(badges) ? badges : [];
  }

  const cutoffTimestamp = resolveDateFilterCutoff(normalizedDateFilter);
  return (Array.isArray(badges) ? badges : []).filter((badge) => (
    resolveBadgeTimestamp(badge) >= cutoffTimestamp
  ));
};
