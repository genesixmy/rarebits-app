import { buildTournamentPlayerProgression } from '@/plugins/tournament/config/playerProfileProgression';

const clampProgressPercent = (value) => Math.min(100, Math.max(0, Math.round(value)));

const buildCountMilestone = ({
  key,
  label,
  description,
  targetValue,
  resolveCurrentValue,
  category,
}) => ({
  key,
  label,
  description,
  targetValue,
  category,
  isUnlocked: (summary) => resolveCurrentValue(summary) >= targetValue,
  buildProgress: (summary) => {
    const currentValue = resolveCurrentValue(summary);
    return {
      currentValue,
      targetValue,
      progressPercent: clampProgressPercent((currentValue / targetValue) * 100),
      remainingCount: Math.max(0, targetValue - currentValue),
    };
  },
});

export const PLAYER_MILESTONE_DEFINITIONS = [
  buildCountMilestone({
    key: 'first_join',
    label: 'First Join',
    description: 'Sertai sekurang-kurangnya satu tournament.',
    targetValue: 1,
    resolveCurrentValue: (summary) => summary.totalJoined,
    category: 'attendance',
  }),
  buildCountMilestone({
    key: 'three_events',
    label: '3 Events',
    description: 'Capai tiga penyertaan tournament.',
    targetValue: 3,
    resolveCurrentValue: (summary) => summary.totalJoined,
    category: 'attendance',
  }),
  buildCountMilestone({
    key: 'five_events',
    label: '5 Events',
    description: 'Capai lima penyertaan tournament.',
    targetValue: 5,
    resolveCurrentValue: (summary) => summary.totalJoined,
    category: 'attendance',
  }),
  buildCountMilestone({
    key: 'ten_events',
    label: '10 Events',
    description: 'Capai sepuluh penyertaan tournament.',
    targetValue: 10,
    resolveCurrentValue: (summary) => summary.totalJoined,
    category: 'attendance',
  }),
  buildCountMilestone({
    key: 'first_crown',
    label: 'First Crown',
    description: 'Menjadi champion sekurang-kurangnya sekali.',
    targetValue: 1,
    resolveCurrentValue: (summary) => summary.championCount,
    category: 'crown',
  }),
  buildCountMilestone({
    key: 'double_crown',
    label: 'Double Crown',
    description: 'Menjadi champion dua kali atau lebih.',
    targetValue: 2,
    resolveCurrentValue: (summary) => summary.championCount,
    category: 'crown',
  }),
  buildCountMilestone({
    key: 'triple_crown',
    label: 'Triple Crown',
    description: 'Menjadi champion tiga kali atau lebih.',
    targetValue: 3,
    resolveCurrentValue: (summary) => summary.championCount,
    category: 'crown',
  }),
  buildCountMilestone({
    key: 'first_win',
    label: 'First Win',
    description: 'Menang sekurang-kurangnya satu match bracket.',
    targetValue: 1,
    resolveCurrentValue: (summary) => summary.matchWinCount,
    category: 'match',
  }),
  buildCountMilestone({
    key: 'five_match_wins',
    label: '5 Match Wins',
    description: 'Kumpul lima kemenangan match bracket.',
    targetValue: 5,
    resolveCurrentValue: (summary) => summary.matchWinCount,
    category: 'match',
  }),
  buildCountMilestone({
    key: 'ten_match_wins',
    label: '10 Match Wins',
    description: 'Kumpul sepuluh kemenangan match bracket.',
    targetValue: 10,
    resolveCurrentValue: (summary) => summary.matchWinCount,
    category: 'match',
  }),
  buildCountMilestone({
    key: 'twenty_match_wins',
    label: '20 Match Wins',
    description: 'Kumpul dua puluh kemenangan match bracket.',
    targetValue: 20,
    resolveCurrentValue: (summary) => summary.matchWinCount,
    category: 'match',
  }),
  buildCountMilestone({
    key: 'hot_streak',
    label: 'Hot Streak',
    description: 'Capai streak champion dua tournament berturut-turut.',
    targetValue: 2,
    resolveCurrentValue: (summary) => summary.bestChampionStreak,
    category: 'streak',
  }),
  buildCountMilestone({
    key: 'streak_master',
    label: 'Streak Master',
    description: 'Capai streak champion tiga tournament berturut-turut.',
    targetValue: 3,
    resolveCurrentValue: (summary) => summary.bestChampionStreak,
    category: 'streak',
  }),
];

export const deriveTournamentPlayerArchetype = ({
  summary = {},
  progression = null,
}) => {
  const championCount = Number(summary?.championCount || 0);
  const matchWinCount = Number(summary?.matchWinCount || 0);
  const totalJoined = Number(summary?.totalJoined || 0);
  const bestChampionStreak = Number(summary?.bestChampionStreak || 0);
  const level = Number(progression?.level || 1);

  if (championCount >= 3) {
    return {
      key: 'triple_crown',
      label: 'Triple Crown',
      description: 'Collecting repeated champion finishes across multiple tournaments.',
      tone: 'crown',
    };
  }

  if (bestChampionStreak >= 3) {
    return {
      key: 'streak_master',
      label: 'Streak Master',
      description: 'Maintains a strong champion streak across tournament history.',
      tone: 'streak',
    };
  }

  if (championCount >= 1) {
    return {
      key: 'crowned_player',
      label: 'Crowned Player',
      description: 'Already secured at least one tournament crown.',
      tone: 'crown',
    };
  }

  if (matchWinCount >= 10) {
    return {
      key: 'win_grinder',
      label: 'Win Grinder',
      description: 'Stacking bracket wins and building momentum match by match.',
      tone: 'match',
    };
  }

  if (totalJoined >= 5 || level >= 5) {
    return {
      key: 'regular_contender',
      label: 'Regular Contender',
      description: 'Shows consistent attendance and keeps progressing through the registry.',
      tone: 'attendance',
    };
  }

  return {
    key: 'new_challenger',
    label: 'New Challenger',
    description: 'Still building early tournament history and first key milestones.',
    tone: 'general',
  };
};

const sortHistoryRows = (history = []) => (
  [...(Array.isArray(history) ? history : [])].sort(
    (left, right) => new Date(right?.joined_at || 0).getTime() - new Date(left?.joined_at || 0).getTime()
  )
);

const calculateCurrentChampionStreak = (rows) => {
  let streak = 0;

  for (const row of rows) {
    if (row?.result_label === 'Champion') {
      streak += 1;
      continue;
    }

    if (row?.result_label === 'Completed' || row?.result_label === 'Ongoing' || row?.result_label === 'Cancelled' || row?.result_label === 'Draft') {
      break;
    }
  }

  return streak;
};

const calculateBestChampionStreak = (rows) => {
  let current = 0;
  let best = 0;

  rows.forEach((row) => {
    if (row?.result_label === 'Champion') {
      current += 1;
      if (current > best) best = current;
      return;
    }

    if (row?.result_label === 'Completed' || row?.result_label === 'Ongoing' || row?.result_label === 'Cancelled' || row?.result_label === 'Draft') {
      current = 0;
    }
  });

  return best;
};

const toNonNegativeInteger = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.floor(parsed);
};

const resolveMatchStatValue = ({ primary, fallback }) => {
  if (primary !== undefined && primary !== null) {
    return toNonNegativeInteger(primary);
  }
  return toNonNegativeInteger(fallback);
};

export const buildTournamentPlayerSummary = ({
  history = [],
  profile = null,
  matchStats = null,
}) => {
  const rows = sortHistoryRows(history);
  const totalJoined = rows.length;
  const championCount = rows.filter((row) => row?.is_champion).length;
  const completedCount = rows.filter((row) => row?.result_label === 'Champion' || row?.result_label === 'Completed').length;
  const ongoingCount = rows.filter((row) => row?.result_label === 'Ongoing').length;
  const latestEntry = rows[0] || null;
  const currentChampionStreak = calculateCurrentChampionStreak(rows);
  const bestChampionStreak = calculateBestChampionStreak(rows);
  const matchWinCount = resolveMatchStatValue({
    primary: matchStats?.match_win_count,
    fallback: profile?.match_win_count,
  });
  const matchLossCount = resolveMatchStatValue({
    primary: matchStats?.match_loss_count,
    fallback: profile?.match_loss_count,
  });
  const resolvedMatchCount = matchWinCount + matchLossCount;
  const matchWinRate = resolvedMatchCount > 0
    ? Math.round((matchWinCount / resolvedMatchCount) * 100)
    : null;

  const summary = {
    totalJoined,
    championCount,
    completedCount,
    ongoingCount,
    matchWinCount,
    matchLossCount,
    resolvedMatchCount,
    matchWinRate,
    latestJoin: latestEntry?.joined_at || profile?.last_joined_at || null,
    latestResultLabel: latestEntry?.result_label || null,
    latestTournamentName: latestEntry?.tournament_name || null,
    currentChampionStreak,
    bestChampionStreak,
  };

  const milestones = PLAYER_MILESTONE_DEFINITIONS.map((definition) => ({
    key: definition.key,
    label: definition.label,
    description: definition.description,
    category: definition.category || 'general',
    ...(definition.buildProgress ? definition.buildProgress(summary) : {}),
    unlocked: definition.isUnlocked(summary),
  }));

  return {
    ...summary,
    archetype: deriveTournamentPlayerArchetype({
      summary,
      progression: buildTournamentPlayerProgression(summary),
    }),
    milestones,
    unlockedMilestones: milestones.filter((milestone) => milestone.unlocked),
  };
};

export const doesGamifyStatsMatchSummary = (stats, summary) => {
  if (!stats || !summary) return false;

  const expectedProgression = buildTournamentPlayerProgression(summary);

  return (
    toNonNegativeInteger(stats.joined_tournaments_count) === toNonNegativeInteger(summary.totalJoined)
    && toNonNegativeInteger(stats.completed_tournaments_count) === toNonNegativeInteger(summary.completedCount)
    && toNonNegativeInteger(stats.champion_count) === toNonNegativeInteger(summary.championCount)
    && toNonNegativeInteger(stats.current_champion_streak) === toNonNegativeInteger(summary.currentChampionStreak)
    && toNonNegativeInteger(stats.best_champion_streak) === toNonNegativeInteger(summary.bestChampionStreak)
    && toNonNegativeInteger(stats.match_win_count) === toNonNegativeInteger(summary.matchWinCount)
    && toNonNegativeInteger(stats.match_loss_count) === toNonNegativeInteger(summary.matchLossCount)
    && toNonNegativeInteger(stats.xp) === toNonNegativeInteger(expectedProgression.xp)
    && toNonNegativeInteger(stats.level) === toNonNegativeInteger(expectedProgression.level)
  );
};
