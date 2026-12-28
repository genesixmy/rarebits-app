const XP_PER_LEVEL = 100;

const toSafeCount = (value) => {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue) || numericValue < 0) return 0;
  return Math.floor(numericValue);
};

const resolveJoinedCount = (source = {}) => (
  toSafeCount(source.joined_tournaments_count ?? source.totalJoined)
);

const resolveCompletedCount = (source = {}) => (
  toSafeCount(source.completed_tournaments_count ?? source.completedCount)
);

const resolveChampionCount = (source = {}) => (
  toSafeCount(source.champion_count ?? source.championCount)
);

const resolveBestChampionStreak = (source = {}) => (
  toSafeCount(source.best_champion_streak ?? source.bestChampionStreak)
);

const resolveMatchWinCount = (source = {}) => (
  toSafeCount(source.match_win_count ?? source.matchWinCount)
);

export const PLAYER_XP_WEIGHTS = {
  joinedTournament: 50,
  completedTournament: 25,
  champion: 100,
  matchWin: 15,
  bestChampionStreak: 20,
};

export const getTournamentPlayerLevelXpSpan = () => XP_PER_LEVEL;

export const calculateTournamentPlayerXp = (source = {}) => {
  const joinedCount = resolveJoinedCount(source);
  const completedCount = resolveCompletedCount(source);
  const championCount = resolveChampionCount(source);
  const matchWinCount = resolveMatchWinCount(source);
  const bestChampionStreak = resolveBestChampionStreak(source);

  return (
    (joinedCount * PLAYER_XP_WEIGHTS.joinedTournament)
    + (completedCount * PLAYER_XP_WEIGHTS.completedTournament)
    + (championCount * PLAYER_XP_WEIGHTS.champion)
    + (matchWinCount * PLAYER_XP_WEIGHTS.matchWin)
    + (bestChampionStreak * PLAYER_XP_WEIGHTS.bestChampionStreak)
  );
};

export const resolveTournamentPlayerLevel = (xp = 0) => {
  const safeXp = toSafeCount(xp);
  return Math.max(1, Math.floor(safeXp / XP_PER_LEVEL) + 1);
};

export const buildTournamentPlayerProgression = (source = {}) => {
  const xp = calculateTournamentPlayerXp(source);
  const level = resolveTournamentPlayerLevel(xp);
  const currentLevelFloorXp = Math.max(0, (level - 1) * XP_PER_LEVEL);
  const nextLevelTargetXp = level * XP_PER_LEVEL;
  const xpIntoLevel = Math.max(0, xp - currentLevelFloorXp);
  const progressPercent = Math.min(100, Math.max(0, (xpIntoLevel / XP_PER_LEVEL) * 100));

  return {
    xp,
    level,
    xpIntoLevel,
    xpForCurrentLevel: currentLevelFloorXp,
    xpForNextLevel: XP_PER_LEVEL,
    nextLevelTargetXp,
    progressPercent,
  };
};
