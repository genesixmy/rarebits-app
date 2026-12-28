import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';
import {
  assignTournamentMatchWinner,
  autoAssignTournamentGroupPools,
  autoAssignTournamentSeeds,
  bootstrapTournamentGroupPools,
  bulkAssignTournamentSeeds,
  clearTournamentGroupAssignments,
  clearTournamentTeamGroupAssignments,
  clearTournamentSeeds,
  clearTournamentGroupMatchResult,
  clearTournamentTeamGroupMatchResult,
  clearTournamentGroupStandingOverride,
  clearTournamentTeamGroupStandingOverride,
  confirmTournamentGroupQualificationReview,
  confirmTournamentTeamGroupQualificationReview,
  createBracketRunFromSnapshot,
  createKnockoutFromGroupStage,
  createTeamKnockoutFromGroupStage,
  createTournamentTeamBracketRunFromSnapshot,
  createTournamentTeam,
  createTournament,
  createTournamentParticipantProfile,
  createTournamentParticipant,
  deleteTournamentTeam,
  deleteTournamentParticipant,
  fetchPublicTournamentViewByCode,
  fetchBracketRunMatches,
  fetchTournamentStages,
  fetchTournamentTeamBracketMatches,
  fetchTournamentTeamBracketRunsHistory,
  fetchTournamentTeamRunCompletionSummary,
  fetchTournamentGroupPools,
  fetchTournamentGroupPoolMembers,
  fetchTournamentGroupMatches,
  fetchTournamentGroupStageSummary,
  fetchTournamentTeamGroupPools,
  fetchTournamentTeamGroupPoolMembers,
  fetchTournamentTeamGroupMatches,
  fetchTournamentTeamGroupStageSummary,
  fetchTournamentParticipantGamifyState,
  fetchTournamentParticipantProfileById,
  fetchTournamentParticipantProfiles,
  fetchTournamentParticipantProfileHistory,
  fetchTournamentPlayerRegistry,
  fetchTournamentPlayerLeaderboard,
  fetchTournamentBracketRunsHistory,
  fetchTournamentRunAuditEvents,
  canStartNewRunFromSnapshot,
  mergeTournamentParticipantProfiles,
  fetchLatestTournamentBracketRun,
  fetchLatestTournamentBracketSnapshot,
  fetchLatestTournamentTeamBracketRun,
  fetchLatestTournamentTeamBracketSnapshot,
  fetchTournamentById,
  fetchTournamentRunCompletionSummary,
  fetchTournamentParticipants,
  fetchTournamentTeams,
  fetchTournamentTemplates,
  fetchTournamentsByUser,
  finalizeTournamentBracketRun,
  finalizeTournamentTeamBracketRun,
  generateTournamentGroupMatches,
  generateTournamentTeamGroupMatches,
  moveTournamentGroupPoolMember,
  moveTournamentTeamGroupPoolMember,
  prepareTournamentBracketSnapshot,
  prepareTournamentTeamBracketSnapshot,
  rebuildBracketRunFromPreparedSnapshot,
  reorderTournamentGroupPoolMember,
  reorderTournamentGroupStandingOverride,
  reorderTournamentTeamGroupPoolMember,
  reorderTournamentTeamGroupStandingOverride,
  resetTournamentGroupQualificationReview,
  resetTournamentTeamGroupQualificationReview,
  resetTournamentMatchResult,
  resetTournamentTeamMatchResult,
  saveTournamentGroupMatchResult,
  saveTournamentTeamGroupMatchResult,
  syncTournamentParticipantGamifyState,
  startNewRunFromPreparedSnapshot,
  assignTournamentTeamMatchWinner,
  bootstrapTournamentTeamGroupPools,
  autoAssignTournamentTeamGroupPools,
  updateTournamentParticipantProfile,
  updateTournamentParticipant,
  updateTournamentTeam,
} from '@/plugins/tournament/services/tournamentService';

export const useTournamentTemplates = () => (
  useQuery({
    queryKey: queryKeys.tournament.templates(),
    queryFn: fetchTournamentTemplates,
    staleTime: 1000 * 60 * 10,
  })
);

export const useTournamentList = (userId) => (
  useQuery({
    queryKey: queryKeys.tournament.listByUser(userId),
    queryFn: () => fetchTournamentsByUser(userId),
    enabled: Boolean(userId),
  })
);

export const useTournamentDetail = ({ tournamentId, userId }) => (
  useQuery({
    queryKey: queryKeys.tournament.detailById(tournamentId),
    queryFn: () => fetchTournamentById({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId),
  })
);

export const useTournamentStages = ({ tournamentId, userId }) => (
  useQuery({
    queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId),
    queryFn: () => fetchTournamentStages({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId),
  })
);

export const useTournamentGroupPools = ({ stageId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.groupPoolsByStage(stageId, userId),
    queryFn: () => fetchTournamentGroupPools({ stageId, userId }),
    enabled: Boolean(stageId && userId) && enabled,
  })
);

export const useTournamentGroupPoolMembers = ({ stageId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.groupPoolMembersByStage(stageId, userId),
    queryFn: () => fetchTournamentGroupPoolMembers({ stageId, userId }),
    enabled: Boolean(stageId && userId) && enabled,
  })
);

export const useTournamentGroupMatches = ({ stageId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId),
    queryFn: () => fetchTournamentGroupMatches({ stageId, userId }),
    enabled: Boolean(stageId && userId) && enabled,
  })
);

export const useTournamentGroupStageSummary = ({ tournamentId, stageId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId),
    queryFn: () => fetchTournamentGroupStageSummary({ tournamentId, stageId, userId }),
    enabled: Boolean(tournamentId && stageId && userId) && enabled,
  })
);

export const useTournamentTeamGroupPools = ({ stageId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamGroupPoolsByStage(stageId, userId),
    queryFn: () => fetchTournamentTeamGroupPools({ stageId, userId }),
    enabled: Boolean(stageId && userId) && enabled,
  })
);

export const useTournamentTeamGroupPoolMembers = ({ stageId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamGroupPoolMembersByStage(stageId, userId),
    queryFn: () => fetchTournamentTeamGroupPoolMembers({ stageId, userId }),
    enabled: Boolean(stageId && userId) && enabled,
  })
);

export const useTournamentTeamGroupMatches = ({ stageId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId),
    queryFn: () => fetchTournamentTeamGroupMatches({ stageId, userId }),
    enabled: Boolean(stageId && userId) && enabled,
  })
);

export const useTournamentTeamGroupStageSummary = ({ tournamentId, stageId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId),
    queryFn: () => fetchTournamentTeamGroupStageSummary({ tournamentId, stageId, userId }),
    enabled: Boolean(tournamentId && stageId && userId) && enabled,
  })
);

export const useTournamentParticipants = ({ tournamentId, userId }) => (
  useQuery({
    queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId),
    queryFn: () => fetchTournamentParticipants({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId),
  })
);

export const useTournamentTeams = ({ tournamentId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamsByTournament(tournamentId, userId),
    queryFn: () => fetchTournamentTeams({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId) && enabled,
  })
);

export const useLatestTournamentTeamBracketSnapshot = ({ tournamentId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamBracketSnapshotByTournament(tournamentId, userId),
    queryFn: () => fetchLatestTournamentTeamBracketSnapshot({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId) && enabled,
  })
);

export const useLatestTournamentTeamBracketRun = ({ tournamentId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamBracketRunByTournament(tournamentId, userId),
    queryFn: () => fetchLatestTournamentTeamBracketRun({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId) && enabled,
  })
);

export const useTournamentTeamBracketMatches = ({ runId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamBracketMatchesByRun(runId, userId),
    queryFn: () => fetchTournamentTeamBracketMatches({ runId, userId }),
    enabled: Boolean(runId && userId) && enabled,
  })
);

export const useTournamentTeamRunCompletionSummary = ({ tournamentId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamRunCompletionSummary(tournamentId, userId),
    queryFn: () => fetchTournamentTeamRunCompletionSummary({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId) && enabled,
  })
);

export const useTournamentTeamBracketRunsHistory = ({ tournamentId, userId, enabled = true }) => (
  useQuery({
    queryKey: queryKeys.tournament.teamRunHistoryByTournament(tournamentId, userId),
    queryFn: () => fetchTournamentTeamBracketRunsHistory({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId) && enabled,
  })
);

export const useTournamentParticipantProfiles = ({
  userId,
  searchTerm = '',
  limit = 6,
  enabled = true,
}) => (
  useQuery({
    queryKey: queryKeys.tournament.participantProfilesSearch(userId, searchTerm, limit),
    queryFn: () => fetchTournamentParticipantProfiles({ userId, searchTerm, limit }),
    enabled: Boolean(userId) && enabled,
    staleTime: 1000 * 30,
  })
);

export const useTournamentParticipantProfileDetail = ({
  userId,
  profileId,
  enabled = true,
}) => (
  useQuery({
    queryKey: queryKeys.tournament.participantProfileDetail(userId, profileId),
    queryFn: () => fetchTournamentParticipantProfileById({ userId, profileId }),
    enabled: Boolean(userId && profileId) && enabled,
    staleTime: 1000 * 30,
  })
);

export const useTournamentPlayerRegistry = ({
  userId,
  searchTerm = '',
  enabled = true,
}) => (
  useQuery({
    queryKey: queryKeys.tournament.playerRegistryByUser(userId, searchTerm),
    queryFn: () => fetchTournamentPlayerRegistry({ userId, searchTerm }),
    enabled: Boolean(userId) && enabled,
    staleTime: 1000 * 30,
  })
);

export const useTournamentPlayerLeaderboard = ({
  userId,
  searchTerm = '',
  filters = {},
  enabled = true,
}) => (
  useQuery({
    queryKey: queryKeys.tournament.playerLeaderboardByUser(userId, searchTerm, filters),
    queryFn: () => fetchTournamentPlayerLeaderboard({ userId, searchTerm, filters }),
    enabled: Boolean(userId) && enabled,
    staleTime: 1000 * 30,
  })
);

export const useTournamentParticipantProfileHistory = ({
  userId,
  profileId,
  dateFilter = 'all',
  enabled = true,
}) => (
  useQuery({
    queryKey: queryKeys.tournament.participantProfileHistory(userId, profileId, dateFilter),
    queryFn: () => fetchTournamentParticipantProfileHistory({ userId, profileId, dateFilter }),
    enabled: Boolean(userId && profileId) && enabled,
    staleTime: 1000 * 30,
  })
);

export const useTournamentParticipantGamifyState = ({
  userId,
  profileId,
  enabled = true,
}) => (
  useQuery({
    queryKey: queryKeys.tournament.participantProfileGamify(userId, profileId),
    queryFn: () => fetchTournamentParticipantGamifyState({ userId, profileId }),
    enabled: Boolean(userId && profileId) && enabled,
    staleTime: 1000 * 30,
  })
);

export const useLatestTournamentBracketSnapshot = ({ tournamentId, userId }) => (
  useQuery({
    queryKey: queryKeys.tournament.bracketSnapshotByTournament(tournamentId, userId),
    queryFn: () => fetchLatestTournamentBracketSnapshot({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId),
  })
);

export const useLatestTournamentBracketRun = ({ tournamentId, userId }) => (
  useQuery({
    queryKey: queryKeys.tournament.bracketRunByTournament(tournamentId, userId),
    queryFn: () => fetchLatestTournamentBracketRun({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId),
  })
);

export const useTournamentBracketRunsHistory = ({ tournamentId, userId }) => (
  useQuery({
    queryKey: queryKeys.tournament.runHistoryByTournament(tournamentId, userId),
    queryFn: () => fetchTournamentBracketRunsHistory({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId),
    refetchOnMount: 'always',
  })
);

export const useTournamentRunAuditEvents = ({ tournamentId, userId, limit = 30 }) => (
  useQuery({
    queryKey: queryKeys.tournament.runAuditEventsByTournament(tournamentId, userId, limit),
    queryFn: () => fetchTournamentRunAuditEvents({ tournamentId, userId, limit }),
    enabled: Boolean(tournamentId && userId),
    refetchOnMount: 'always',
  })
);

export const useCanStartNewRunFromSnapshot = ({ tournamentId, userId }) => (
  useQuery({
    queryKey: queryKeys.tournament.canStartNewRunFromSnapshot(tournamentId, userId),
    queryFn: () => canStartNewRunFromSnapshot({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId),
  })
);

export const useBracketRunMatches = ({ runId, userId }) => (
  useQuery({
    queryKey: queryKeys.tournament.bracketMatchesByRun(runId, userId),
    queryFn: () => fetchBracketRunMatches({ runId, userId }),
    enabled: Boolean(runId && userId),
  })
);

export const useTournamentRunCompletionSummary = ({ tournamentId, userId }) => (
  useQuery({
    queryKey: queryKeys.tournament.runCompletionSummary(tournamentId, userId),
    queryFn: () => fetchTournamentRunCompletionSummary({ tournamentId, userId }),
    enabled: Boolean(tournamentId && userId),
    refetchOnMount: 'always',
  })
);

export const usePublicTournamentView = ({ publicCode }) => (
  useQuery({
    queryKey: queryKeys.tournament.publicView(publicCode),
    queryFn: () => fetchPublicTournamentViewByCode({ publicCode }),
    enabled: Boolean(String(publicCode || '').trim()),
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 15000,
  })
);

export const useCreateTournament = (userId) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ template, baseValues, dynamicSettings, recommendationMeta }) => createTournament({
      userId,
      template,
      baseValues,
      dynamicSettings,
      recommendationMeta,
    }),
    onSuccess: async (createdTournament) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.listByUser(userId) });
      if (createdTournament?.id) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(createdTournament.id) });
      }
    },
  });
};

export const useCreateTournamentTeam = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (values) => createTournamentTeam({ tournamentId, userId, values }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ predicate: (query) => Array.isArray(query.queryKey) && query.queryKey[0] === 'tournament-team-group-stage-summary' });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useUpdateTournamentTeam = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ teamId, values }) => updateTournamentTeam({ tournamentId, teamId, userId, values }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ predicate: (query) => Array.isArray(query.queryKey) && query.queryKey[0] === 'tournament-team-group-stage-summary' });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useDeleteTournamentTeam = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (teamId) => deleteTournamentTeam({ tournamentId, teamId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ predicate: (query) => Array.isArray(query.queryKey) && query.queryKey[0] === 'tournament-team-group-stage-summary' });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const usePrepareTournamentTeamBracketSnapshot = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ forceReprepare = false } = {}) => prepareTournamentTeamBracketSnapshot({
      tournamentId,
      userId,
      forceReprepare,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useCreateTournamentTeamBracketRunFromSnapshot = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ forceRegenerate = false } = {}) => createTournamentTeamBracketRunFromSnapshot({
      tournamentId,
      userId,
      forceRegenerate,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamRunHistoryByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketMatchesRoot() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamRunCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.listByUser(userId) });
    },
  });
};

export const useAssignTournamentTeamMatchWinner = ({ tournamentId, userId, runId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ matchId, selectedSide, scoreA, scoreB, matchFormat }) => assignTournamentTeamMatchWinner({
      runId,
      tournamentId,
      userId,
      matchId,
      selectedSide,
      scoreA,
      scoreB,
      matchFormat,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketMatchesByRun(runId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamRunCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useResetTournamentTeamMatchResult = ({ tournamentId, userId, runId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ matchId }) => resetTournamentTeamMatchResult({
      runId,
      tournamentId,
      userId,
      matchId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketMatchesByRun(runId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamRunCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useFinalizeTournamentTeamBracketRun = ({ tournamentId, userId, runId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => finalizeTournamentTeamBracketRun({
      runId,
      tournamentId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamRunHistoryByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketMatchesRoot() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamRunCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.listByUser(userId) });
    },
  });
};

export const useBootstrapTournamentTeamGroupPools = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => bootstrapTournamentTeamGroupPools({ tournamentId, stageId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupPoolsByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useAutoAssignTournamentTeamGroupPools = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => autoAssignTournamentTeamGroupPools({ tournamentId, stageId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamsByTournament(tournamentId, userId) });
    },
  });
};

export const useClearTournamentTeamGroupAssignments = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => clearTournamentTeamGroupAssignments({ stageId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamsByTournament(tournamentId, userId) });
    },
  });
};

export const useGenerateTournamentTeamGroupMatches = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => generateTournamentTeamGroupMatches({ stageId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useMoveTournamentTeamGroupPoolMember = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ memberId, targetPoolId }) => moveTournamentTeamGroupPoolMember({
      stageId,
      userId,
      memberId,
      targetPoolId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useReorderTournamentTeamGroupPoolMember = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ memberId, direction }) => reorderTournamentTeamGroupPoolMember({
      stageId,
      userId,
      memberId,
      direction,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useReorderTournamentTeamGroupStandingOverride = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ poolId, teamId, direction }) => reorderTournamentTeamGroupStandingOverride({
      tournamentId,
      stageId,
      poolId,
      userId,
      teamId,
      direction,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupPoolsByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useClearTournamentTeamGroupStandingOverride = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ poolId }) => clearTournamentTeamGroupStandingOverride({
      stageId,
      poolId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupPoolsByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useConfirmTournamentTeamGroupQualificationReview = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => confirmTournamentTeamGroupQualificationReview({
      tournamentId,
      stageId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useResetTournamentTeamGroupQualificationReview = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => resetTournamentTeamGroupQualificationReview({
      stageId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useSaveTournamentTeamGroupMatchResult = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ matchId, scoreA, scoreB }) => saveTournamentTeamGroupMatchResult({
      tournamentId,
      stageId,
      matchId,
      userId,
      scoreA,
      scoreB,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useClearTournamentTeamGroupMatchResult = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ matchId }) => clearTournamentTeamGroupMatchResult({
      stageId,
      matchId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useCreateTeamKnockoutFromGroupStage = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => createTeamKnockoutFromGroupStage({
      tournamentId,
      stageId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamGroupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamRunHistoryByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamBracketMatchesRoot() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.teamRunCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useBootstrapTournamentGroupPools = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => bootstrapTournamentGroupPools({ tournamentId, stageId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupPoolsByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useAutoAssignTournamentGroupPools = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => autoAssignTournamentGroupPools({ tournamentId, stageId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
    },
  });
};

export const useClearTournamentGroupAssignments = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => clearTournamentGroupAssignments({ stageId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
    },
  });
};

export const useGenerateTournamentGroupMatches = ({ stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => generateTournamentGroupMatches({ stageId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ predicate: (query) => Array.isArray(query.queryKey) && query.queryKey[0] === 'tournament-group-stage-summary' });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ predicate: (query) => Array.isArray(query.queryKey) && query.queryKey[0] === 'tournament-stages' });
    },
  });
};

export const useMoveTournamentGroupPoolMember = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ memberId, targetPoolId }) => moveTournamentGroupPoolMember({
      stageId,
      userId,
      memberId,
      targetPoolId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useReorderTournamentGroupPoolMember = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ memberId, direction }) => reorderTournamentGroupPoolMember({
      stageId,
      userId,
      memberId,
      direction,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupPoolMembersByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useReorderTournamentGroupStandingOverride = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ poolId, participantId, direction }) => reorderTournamentGroupStandingOverride({
      tournamentId,
      stageId,
      poolId,
      userId,
      participantId,
      direction,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupPoolsByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useClearTournamentGroupStandingOverride = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ poolId }) => clearTournamentGroupStandingOverride({
      stageId,
      poolId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupPoolsByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useConfirmTournamentGroupQualificationReview = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => confirmTournamentGroupQualificationReview({
      tournamentId,
      stageId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useResetTournamentGroupQualificationReview = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => resetTournamentGroupQualificationReview({
      stageId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useSaveTournamentGroupMatchResult = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ matchId, scoreA, scoreB }) => saveTournamentGroupMatchResult({
      tournamentId,
      stageId,
      matchId,
      userId,
      scoreA,
      scoreB,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useClearTournamentGroupMatchResult = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ matchId }) => clearTournamentGroupMatchResult({
      stageId,
      matchId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useCreateKnockoutFromGroupStage = ({ tournamentId, stageId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => createKnockoutFromGroupStage({
      tournamentId,
      stageId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupMatchesByStage(stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.groupStageSummaryByStage(tournamentId, stageId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.stagesByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runHistoryByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runAuditEventsRoot(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketMatchesRoot() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useCreateTournamentParticipant = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (values) => createTournamentParticipant({ tournamentId, userId, values }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfilesRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerRegistryRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerLeaderboardRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useCreateTournamentParticipantProfile = ({ userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (values) => createTournamentParticipantProfile({ userId, values }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfilesRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerRegistryRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerLeaderboardRoot(userId) });
    },
  });
};

export const useUpdateTournamentParticipantProfile = ({ userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ profileId, values }) => updateTournamentParticipantProfile({ userId, profileId, values }),
    onSuccess: async (updatedProfile) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfilesRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileDetail(userId, updatedProfile?.id) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerRegistryRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerLeaderboardRoot(userId) });
      if (updatedProfile?.id) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileHistoryRoot(userId, updatedProfile.id) });
      }
    },
  });
};

export const useSyncTournamentParticipantGamifyState = ({ userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ profileIds, sourceTournamentId = null, sourceRunId = null }) => syncTournamentParticipantGamifyState({
      userId,
      profileIds,
      sourceTournamentId,
      sourceRunId,
    }),
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerRegistryRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerLeaderboardRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfilesRoot(userId) });
      await Promise.all(
        (variables?.profileIds || []).map(async (profileId) => {
          await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileGamify(userId, profileId) });
          await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileHistoryRoot(userId, profileId) });
          await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileDetail(userId, profileId) });
        })
      );
    },
  });
};

export const useMergeTournamentParticipantProfiles = ({ userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ sourceProfileId, targetProfileId }) => mergeTournamentParticipantProfiles({
      userId,
      sourceProfileId,
      targetProfileId,
    }),
    onSuccess: async (result) => {
      const sourceProfileId = result?.source_profile_id || null;
      const targetProfileId = result?.target_profile_id || null;

      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfilesRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerRegistryRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerLeaderboardRoot(userId) });

      if (sourceProfileId) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileDetail(userId, sourceProfileId) });
        await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileHistoryRoot(userId, sourceProfileId) });
        await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileGamify(userId, sourceProfileId) });
      }

      if (targetProfileId) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileDetail(userId, targetProfileId) });
        await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileHistoryRoot(userId, targetProfileId) });
        await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfileGamify(userId, targetProfileId) });
      }

      await queryClient.invalidateQueries({
        predicate: (query) => Array.isArray(query.queryKey) && query.queryKey[0] === 'tournament-participants',
      });
    },
  });
};

export const useUpdateTournamentParticipant = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ participantId, values }) => updateTournamentParticipant({ participantId, userId, values, tournamentId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useBulkAssignTournamentSeeds = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (assignments) => bulkAssignTournamentSeeds({ tournamentId, userId, assignments }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useAutoAssignTournamentSeeds = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => autoAssignTournamentSeeds({ tournamentId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useClearTournamentSeeds = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => clearTournamentSeeds({ tournamentId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const usePrepareTournamentBracketSnapshot = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ tournament, forceReprepare }) => prepareTournamentBracketSnapshot({
      tournamentId,
      userId,
      tournament,
      forceReprepare,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useCreateBracketRunFromSnapshot = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ forceRegenerate }) => createBracketRunFromSnapshot({
      tournamentId,
      userId,
      forceRegenerate,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runHistoryByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runAuditEventsRoot(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.canStartNewRunFromSnapshot(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketMatchesRoot() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useAssignTournamentMatchWinner = ({ tournamentId, userId, runId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ matchId, selectedSide, scoreA, scoreB, matchFormat }) => assignTournamentMatchWinner({
      runId,
      tournamentId,
      userId,
      matchId,
      selectedSide,
      scoreA,
      scoreB,
      matchFormat,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketMatchesByRun(runId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useResetTournamentMatchResult = ({ tournamentId, userId, runId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ matchId }) => resetTournamentMatchResult({
      runId,
      tournamentId,
      userId,
      matchId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketMatchesByRun(runId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useRebuildBracketRunFromPreparedSnapshot = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => rebuildBracketRunFromPreparedSnapshot({
      tournamentId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runHistoryByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runAuditEventsRoot(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.canStartNewRunFromSnapshot(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketMatchesRoot() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
    },
  });
};

export const useStartNewRunFromPreparedSnapshot = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => startNewRunFromPreparedSnapshot({
      tournamentId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runHistoryByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runAuditEventsRoot(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.canStartNewRunFromSnapshot(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketMatchesRoot() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.listByUser(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfilesRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerRegistryRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerLeaderboardRoot(userId) });
    },
  });
};

export const useFinalizeTournamentBracketRun = ({ tournamentId, userId, runId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => finalizeTournamentBracketRun({
      runId,
      tournamentId,
      userId,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketRunByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runHistoryByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runAuditEventsRoot(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.canStartNewRunFromSnapshot(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketSnapshotByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.bracketMatchesRoot() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.runCompletionSummary(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.listByUser(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfilesRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerRegistryRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerLeaderboardRoot(userId) });
    },
  });
};

export const useDeleteTournamentParticipant = ({ tournamentId, userId }) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (participantId) => deleteTournamentParticipant({ participantId, userId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantsByTournament(tournamentId, userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.detailById(tournamentId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.participantProfilesRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerRegistryRoot(userId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tournament.playerLeaderboardRoot(userId) });
    },
  });
};
