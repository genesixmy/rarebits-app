// Central query key map for gradual migration.
// Use these helpers for new code and safe refactors.

export const queryKeys = {
  auth: () => ["auth"],
  user: () => ["user"],

  invoices: {
    all: () => ["invoices"],
    detail: (invoiceId) => ["invoice", invoiceId],
    itemsByUser: (userId) => ["invoice-items", userId],
    shipmentStatusList: (userId, shipmentIds = []) => [
      "invoice-list-shipment-statuses",
      userId,
      shipmentIds,
    ],
  },

  inventory: {
    itemsByUser: (userId) => ["items", userId],
    availableItemsByUser: (userId) => ["available-items", userId],
    uninvoicedByUser: (userId) => ["uninvoiced-items", userId],
    uninvoicedByClient: (clientId, userId) => ["uninvoiced-items", clientId, userId],
  },

  clients: {
    allByUser: (userId) => ["clients", userId],
    detail: (clientId) => ["client", clientId],
    // Legacy alias still exists in codebase; keep helper for transition only.
    legacyPelanggan: () => ["pelanggan"],
  },

  wallet: {
    allByUser: (userId) => ["wallets", userId],
    account: (accountId, userId) => ["wallet", accountId, userId],
    transactionsAllByUser: (userId) => ["transactions", userId, "all"],
    transactionsByAccount: (accountId, userId) => ["transactions", accountId, userId],
    receiptsByUser: (userId) => ["wallet-receipts", userId],
    allWalletsByUser: (userId) => ["allWallets", userId],
  },

  dashboard: {
    root: () => ["dashboard"],
    salesByUser: (userId) => ["dashboard-sales", userId],
    categoriesByUser: (userId) => ["dashboard-categories", userId],
    businessWalletsByUser: (userId) => ["business-wallets", userId],
    businessBalanceByUser: (userId) => ["dashboard-business-wallet-balance", userId],
    expensesByUserAndRange: (userId, walletCount, startDate, endDate) => [
      "dashboard-expenses",
      userId,
      walletCount,
      startDate,
      endDate,
    ],
    refundsByUserAndRange: (userId, startDate, endDate) => [
      "dashboard-refunds",
      userId,
      startDate,
      endDate,
    ],
  },

  reminders: {
    allByUser: (userId) => ["reminders", userId],
    occurrencesByUser: (userId) => ["reminder-occurrences", userId],
    dashboardTodayByUser: (userId) => ["dashboard-reminders-today", userId],
    dashboardOccurrencesByUser: (userId) => ["dashboard-reminder-occurrences", userId],
  },

  tournament: {
    templates: () => ["tournament-templates"],
    listByUser: (userId) => ["tournaments", userId],
    detailById: (tournamentId) => ["tournament", tournamentId],
    stagesByTournament: (tournamentId, userId) => ["tournament-stages", tournamentId, userId],
    groupPoolsByStage: (stageId, userId) => ["tournament-group-pools", stageId, userId],
    groupPoolMembersByStage: (stageId, userId) => ["tournament-group-pool-members", stageId, userId],
    groupMatchesByStage: (stageId, userId) => ["tournament-group-matches", stageId, userId],
    groupStageSummaryByStage: (tournamentId, stageId, userId) => ["tournament-group-stage-summary", tournamentId, stageId, userId],
    teamGroupPoolsByStage: (stageId, userId) => ["tournament-team-group-pools", stageId, userId],
    teamGroupPoolMembersByStage: (stageId, userId) => ["tournament-team-group-pool-members", stageId, userId],
    teamGroupMatchesByStage: (stageId, userId) => ["tournament-team-group-matches", stageId, userId],
    teamGroupStageSummaryByStage: (tournamentId, stageId, userId) => ["tournament-team-group-stage-summary", tournamentId, stageId, userId],
    participantsByTournament: (tournamentId, userId) => ["tournament-participants", tournamentId, userId],
    teamsByTournament: (tournamentId, userId) => ["tournament-teams", tournamentId, userId],
    teamBracketSnapshotByTournament: (tournamentId, userId) => ["tournament-team-bracket-snapshot", tournamentId, userId],
    teamBracketRunByTournament: (tournamentId, userId) => ["tournament-team-bracket-run", tournamentId, userId],
    teamBracketMatchesRoot: () => ["tournament-team-bracket-matches"],
    teamBracketMatchesByRun: (runId, userId) => ["tournament-team-bracket-matches", runId, userId],
    teamRunCompletionSummary: (tournamentId, userId) => ["tournament-team-run-completion-summary", tournamentId, userId],
    teamRunHistoryByTournament: (tournamentId, userId) => ["tournament-team-run-history", tournamentId, userId],
    participantProfilesRoot: (userId) => ["tournament-participant-profiles", userId],
    participantProfileDetail: (userId, profileId) => ["tournament-participant-profile", userId, profileId],
    participantProfilesSearch: (userId, searchTerm = "", limit = 6) => [
      "tournament-participant-profiles",
      userId,
      String(searchTerm || "").trim().toLowerCase(),
      limit,
    ],
    playerRegistryRoot: (userId) => ["tournament-player-registry", userId],
    playerRegistryByUser: (userId, searchTerm = "") => [
      "tournament-player-registry",
      userId,
      String(searchTerm || "").trim().toLowerCase(),
    ],
    playerLeaderboardRoot: (userId) => ["tournament-player-leaderboard", userId],
    playerLeaderboardByUser: (userId, searchTerm = "", filters = {}) => [
      "tournament-player-leaderboard",
      userId,
      String(searchTerm || "").trim().toLowerCase(),
      String(filters?.dateFilter || 'all').trim().toLowerCase(),
      {
        championsOnly: Boolean(filters?.championsOnly),
        highLevelOnly: Boolean(filters?.highLevelOnly),
        recentlyActiveOnly: Boolean(filters?.recentlyActiveOnly),
      },
    ],
    participantProfileHistory: (userId, profileId, dateFilter = 'all') => [
      "tournament-participant-profile-history",
      userId,
      profileId,
      String(dateFilter || 'all').trim().toLowerCase(),
    ],
    participantProfileHistoryRoot: (userId, profileId) => [
      "tournament-participant-profile-history",
      userId,
      profileId,
    ],
    participantProfileGamify: (userId, profileId) => [
      "tournament-participant-profile-gamify",
      userId,
      profileId,
    ],
    bracketSnapshotByTournament: (tournamentId, userId) => ["tournament-bracket-snapshot", tournamentId, userId],
    bracketRunByTournament: (tournamentId, userId) => ["tournament-bracket-run", tournamentId, userId],
    runHistoryByTournament: (tournamentId, userId) => ["tournament-run-history", tournamentId, userId],
    runAuditEventsRoot: (tournamentId, userId) => ["tournament-run-audit-events", tournamentId, userId],
    runAuditEventsByTournament: (tournamentId, userId, limit = 30) => ["tournament-run-audit-events", tournamentId, userId, limit],
    bracketMatchesRoot: () => ["tournament-bracket-matches"],
    bracketMatchesByRun: (runId, userId) => ["tournament-bracket-matches", runId, userId],
    runCompletionSummary: (tournamentId, userId) => ["tournament-run-completion-summary", tournamentId, userId],
    canStartNewRunFromSnapshot: (tournamentId, userId) => ["tournament-start-new-run-eligibility", tournamentId, userId],
    publicView: (publicCode) => ["tournament-public-view", publicCode],
  },
};
