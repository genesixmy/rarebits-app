import {
  filterTournamentPlayerBadgesByDateFilter,
  filterTournamentPlayerHistoryByDateFilter,
} from '@/plugins/tournament/config/playerDateFilters.js';

const toTimestamp = (value) => {
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

const buildJoinEvent = (entry) => ({
  id: `join-${entry.id}`,
  type: 'joined',
  tone: 'attendance',
  timestamp: entry.joined_at || entry.created_at || null,
  title: 'Joined Tournament',
  description: entry.tournament_name || 'Tournament',
  detail: entry.participant_ign_snapshot
    ? `Snapshot IGN: ${entry.participant_ign_snapshot}`
    : 'Participant snapshot linked to registry player.',
  tournamentId: entry.tournament_id || null,
  publicCode: entry.public_code || null,
  chips: [
    entry.bracket_type ? String(entry.bracket_type) : null,
    entry.venue || null,
  ].filter(Boolean),
});

const buildResultEvent = (entry) => {
  if (!entry?.latest_run_completed_at || !entry?.result_label) return null;

  const title = entry.result_label === 'Champion'
    ? 'Champion Finish'
    : `${entry.result_label} Result`;

  return {
    id: `result-${entry.id}`,
    type: 'result',
    tone: entry.result_label === 'Champion' ? 'crown' : 'general',
    timestamp: entry.latest_run_completed_at,
    title,
    description: entry.tournament_name || 'Tournament',
    detail: entry.latest_run_status
      ? `Run status: ${String(entry.latest_run_status).toUpperCase()}`
      : 'Tournament result recorded.',
    tournamentId: entry.tournament_id || null,
    publicCode: entry.public_code || null,
    chips: [
      entry.result_label,
      entry.event_date || null,
    ].filter(Boolean),
  };
};

const buildBadgeEvent = (badge) => ({
  id: `badge-${badge.id || `${badge.profile_id}-${badge.badge_key}`}`,
  type: 'badge',
  tone: 'badge',
  timestamp: badge.unlocked_at || badge.created_at || null,
  title: 'Badge Unlocked',
  description: badge.badge_label || 'Badge',
  detail: badge?.metadata_json?.description || 'Milestone badge unlocked.',
  tournamentId: badge.source_tournament_id || null,
  publicCode: badge.source_tournament_public_code || null,
  chips: [
    badge.source_tournament_name || null,
    badge.source_run_status ? String(badge.source_run_status).toUpperCase() : null,
  ].filter(Boolean),
});

const sortTimelineEvents = (events = []) => (
  [...events].sort((left, right) => {
    const timestampDiff = toTimestamp(right.timestamp) - toTimestamp(left.timestamp);
    if (timestampDiff !== 0) return timestampDiff;
    return String(left.id || '').localeCompare(String(right.id || ''));
  })
);

export const buildTournamentPlayerActivityTimeline = ({
  history = [],
  badges = [],
  dateFilter = 'all',
}) => {
  const filteredHistory = filterTournamentPlayerHistoryByDateFilter({
    history,
    dateFilter,
  });
  const filteredBadges = filterTournamentPlayerBadgesByDateFilter({
    badges,
    dateFilter,
  });

  const joinEvents = filteredHistory.map(buildJoinEvent);
  const resultEvents = filteredHistory
    .map(buildResultEvent)
    .filter(Boolean);
  const badgeEvents = filteredBadges.map(buildBadgeEvent);

  const events = sortTimelineEvents([
    ...joinEvents,
    ...resultEvents,
    ...badgeEvents,
  ]);

  return {
    events,
    summary: {
      totalEvents: events.length,
      joinEvents: joinEvents.length,
      resultEvents: resultEvents.length,
      badgeEvents: badgeEvents.length,
      latestActivityAt: events[0]?.timestamp || null,
    },
  };
};
