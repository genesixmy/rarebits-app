import { supabase } from '@/lib/customSupabaseClient';
import {
  buildBracketInputSnapshot,
  validateBracketPreparationReadiness,
} from '@/plugins/tournament/config/bracketPreparation';
import { generateSingleEliminationMatchSkeleton } from '@/plugins/tournament/config/bracketRunSkeleton';
import {
  MATCH_STATUS,
  buildResetMatchPayload,
  canAssignWinner,
  canResetMatch,
  canOverwriteDownstreamSlot,
  getPropagationTargetSlot,
  isDownstreamLockedForCorrection,
  resolveMatchStatus,
  resolveMatchWinnerPayload,
} from '@/plugins/tournament/config/matchProgression';
import {
  isManualWinnerAllowed,
  normalizeMatchFormat,
  resolveWinnerFromScore,
  validateMatchScore,
} from '@/plugins/tournament/config/matchScoring';
import {
  getRunCompletionSummary,
  isBracketRunCompletable,
  resolveRunChampion,
} from '@/plugins/tournament/config/runCompletion';
import { RUN_AUDIT_EVENT_TYPE } from '@/plugins/tournament/config/runAuditEvents';
import { RUN_STATUS, canTransitionRunStatus, isRunEditable, isRunFinalized } from '@/plugins/tournament/config/runStatuses';
import {
  buildAutoSeedAssignments,
  normalizeSeedNumberInput,
} from '@/plugins/tournament/config/seedingRules';
import {
  MAX_TOURNAMENT_IGN_LENGTH,
  findDuplicateTournamentParticipant,
  normalizeParticipantIgn,
  sanitizeParticipantIgn,
} from '@/plugins/tournament/config/participantIdentity';
import {
  PLAYER_MILESTONE_DEFINITIONS,
  deriveTournamentPlayerArchetype,
  doesGamifyStatsMatchSummary,
  buildTournamentPlayerSummary,
} from '@/plugins/tournament/config/playerProfileSummary';
import {
  GROUP_STAGE_MATCH_STATUS,
  autoAssignParticipantsToPools,
  buildTournamentGroupPoolBlueprints,
  generateRoundRobinMatchesForPools,
  normalizeTournamentGroupStageSettings,
} from '@/plugins/tournament/config/groupStage';
import {
  buildGroupQualificationSignature,
  buildGroupQualificationPreview,
  calculateGroupStageStandings,
  getGroupStandingOverrideKey,
  validateGroupQualificationReadiness,
} from '@/plugins/tournament/config/groupStandings';
import {
  TOURNAMENT_STAGE_FLOW,
  TOURNAMENT_STAGE_STATUS,
  TOURNAMENT_STAGE_TYPE,
  buildTournamentStageBlueprints,
  normalizeTournamentStageFlow,
} from '@/plugins/tournament/config/tournamentStages';
import {
  TOURNAMENT_COMPETITION_MODE,
  normalizeTournamentCompetitionMode,
} from '@/plugins/tournament/config/tournamentCompetitionModes.js';
import {
  TOURNAMENT_TEAM_ROSTER_SIZE,
  TOURNAMENT_TEAM_STATUS,
  normalizeTournamentTeamSeedNumber,
  normalizeTournamentTeamStatus,
  sanitizeTournamentTeamName,
} from '@/plugins/tournament/config/tournamentTeams.js';
import {
  TEAM_GROUP_STAGE_MATCH_STATUS,
  autoAssignTeamsToPools,
  buildTournamentTeamGroupPoolBlueprints,
  generateRoundRobinTeamMatchesForPools,
  normalizeTournamentTeamGroupStageSettings,
} from '@/plugins/tournament/config/teamGroupStage.js';
import {
  buildTeamGroupQualificationPreview,
  buildTeamGroupQualificationSignature,
  calculateTeamGroupStageStandings,
  getTeamGroupStandingOverrideKey,
  validateTeamGroupQualificationReadiness,
} from '@/plugins/tournament/config/teamGroupStandings.js';
import {
  buildTournamentTeamBracketInputSnapshot,
  validateTournamentTeamBracketReadiness,
} from '@/plugins/tournament/config/teamBracketPreparation.js';
import { generateTeamSingleEliminationMatchSkeleton } from '@/plugins/tournament/config/teamBracketRunSkeleton.js';
import {
  buildResetTeamMatchPayload,
  canAssignTeamWinner,
  canOverwriteTeamDownstreamSlot,
  canResetTeamMatch,
  getTeamPropagationTargetSlot,
  isTeamDownstreamLockedForCorrection,
  resolveTeamMatchStatus,
  resolveTeamMatchWinnerPayload,
} from '@/plugins/tournament/config/teamMatchProgression.js';
import {
  getTeamRunCompletionSummary,
  isTeamBracketRunCompletable,
  resolveTeamRunChampion,
} from '@/plugins/tournament/config/teamRunCompletion.js';
import {
  filterTournamentPlayerHistoryByDateFilter,
  normalizeTournamentPlayerDateFilter,
} from '@/plugins/tournament/config/playerDateFilters.js';
import { buildTournamentPlayerProgression } from '@/plugins/tournament/config/playerProfileProgression';
import { resolvePublicTournamentViewModel } from '@/plugins/tournament/config/publicSpectator.js';
import { deriveTournamentStatusFromRunStatus } from '@/plugins/tournament/config/tournamentStatus';

const sanitizeSlugPart = (value) => (
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
);

export const toTournamentSlug = (name, fallback = 'tournament') => {
  const base = sanitizeSlugPart(name);
  if (base) return base.slice(0, 90);
  return fallback;
};

const participantProfileSelectFields = `
  id,
  user_id,
  ign,
  ign_normalized,
  full_name,
  phone_number,
  phone_number_normalized,
  last_joined_at,
  created_at,
  updated_at
`;

const tournamentParticipantSelectFields = `
  id,
  tournament_id,
  user_id,
  profile_id,
  display_name,
  phone_number,
  participant_code,
  registration_status,
  payment_status,
  check_in_status,
  seed_number,
  notes,
  created_at,
  updated_at
`;

const tournamentStageSelectFields = `
  id,
  tournament_id,
  user_id,
  stage_order,
  stage_type,
  name,
  status,
  settings_json,
  created_at,
  updated_at
`;

const tournamentGroupPoolSelectFields = `
  id,
  stage_id,
  user_id,
  pool_name,
  pool_order,
  settings_json,
  created_at,
  updated_at
`;

const tournamentGroupPoolMemberSelectFields = `
  id,
  stage_id,
  pool_id,
  user_id,
  participant_id,
  seed_number,
  created_at,
  updated_at
`;

const tournamentGroupMatchSelectFields = `
  id,
  stage_id,
  pool_id,
  user_id,
  round_index,
  match_index,
  participant_a_id,
  participant_b_id,
  score_a,
  score_b,
  winner_participant_id,
  match_status,
  completed_at,
  created_at,
  updated_at
`;

const tournamentTeamGroupPoolSelectFields = `
  id,
  stage_id,
  user_id,
  pool_name,
  pool_order,
  settings_json,
  created_at,
  updated_at
`;

const tournamentTeamGroupPoolMemberSelectFields = `
  id,
  stage_id,
  pool_id,
  user_id,
  team_id,
  seed_number,
  created_at,
  updated_at
`;

const tournamentTeamGroupMatchSelectFields = `
  id,
  stage_id,
  pool_id,
  user_id,
  round_index,
  match_index,
  team_a_id,
  team_b_id,
  score_a,
  score_b,
  winner_team_id,
  match_status,
  completed_at,
  created_at,
  updated_at
`;

const tournamentTeamMemberSelectFields = `
  id,
  tournament_id,
  team_id,
  user_id,
  profile_id,
  member_order,
  created_at,
  updated_at,
  participant_profiles (
    ${participantProfileSelectFields}
  )
`;

const tournamentTeamSelectFields = `
  id,
  tournament_id,
  user_id,
  team_name,
  seed_number,
  status,
  created_at,
  updated_at,
  tournament_team_members (
    ${tournamentTeamMemberSelectFields}
  )
`;

const tournamentTeamBracketSnapshotSelectFields = `
  id,
  tournament_id,
  stage_id,
  user_id,
  bracket_type,
  snapshot_status,
  team_count,
  seeded_count,
  snapshot_json,
  created_at,
  updated_at
`;

const tournamentTeamBracketRunSelectFields = `
  id,
  tournament_id,
  stage_id,
  user_id,
  snapshot_id,
  bracket_type,
  status,
  total_rounds,
  team_count,
  champion_name,
  champion_seed_number,
  champion_snapshot_ref,
  final_match_id,
  completed_at,
  created_at,
  updated_at
`;

const tournamentTeamBracketMatchSelectFields = `
  id,
  run_id,
  tournament_id,
  stage_id,
  user_id,
  round_index,
  match_index,
  source_snapshot_id,
  seed_a,
  seed_b,
  team_a_name,
  team_b_name,
  team_a_snapshot_ref,
  team_b_snapshot_ref,
  match_status,
  score_a,
  score_b,
  winner_team_name,
  winner_seed_number,
  winner_source_slot,
  winner_snapshot_ref,
  completed_at,
  winner_slot_target_id,
  loser_slot_target_id,
  created_at,
  updated_at
`;

const participantProfileStatsSelectFields = `
  profile_id,
  user_id,
  joined_tournaments_count,
  completed_tournaments_count,
  champion_count,
  match_win_count,
  match_loss_count,
  current_champion_streak,
  best_champion_streak,
  xp,
  level,
  last_joined_at,
  last_synced_at,
  created_at,
  updated_at
`;

const normalizeParticipantPhone = (value) => (
  String(value || '')
    .replace(/\D+/g, '')
    .trim()
);

const sanitizeParticipantProfileSearchValue = (value) => (
  String(value || '')
    .replace(/[,%()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
);

const sanitizeParticipantFullName = (value) => (
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
);

const assertValidParticipantIgn = (value) => {
  const trimmedIgn = sanitizeParticipantIgn(value);
  if (!trimmedIgn) throw new Error('IGN wajib diisi.');
  if (trimmedIgn.length > MAX_TOURNAMENT_IGN_LENGTH) {
    throw new Error(`IGN maksimum ${MAX_TOURNAMENT_IGN_LENGTH} aksara.`);
  }
  return trimmedIgn;
};

const sanitizeTournamentTeamProfileIds = (profileIds = []) => (
  Array.from(new Set((Array.isArray(profileIds) ? profileIds : []).filter(Boolean)))
);

const assertValidTournamentTeamPayload = ({ teamName, profileIds }) => {
  const sanitizedTeamName = sanitizeTournamentTeamName(teamName);
  if (!sanitizedTeamName) {
    throw new Error('Nama team wajib diisi.');
  }

  const uniqueProfileIds = sanitizeTournamentTeamProfileIds(profileIds);
  if (uniqueProfileIds.length !== TOURNAMENT_TEAM_ROSTER_SIZE) {
    throw new Error(`Setiap team mesti mempunyai tepat ${TOURNAMENT_TEAM_ROSTER_SIZE} pemain aktif.`);
  }

  return {
    teamName: sanitizedTeamName,
    profileIds: uniqueProfileIds,
  };
};

const normalizeTournamentTeamRow = (row) => {
  const roster = (Array.isArray(row?.tournament_team_members) ? row.tournament_team_members : [])
    .map((member) => ({
      id: member?.id || null,
      tournament_id: member?.tournament_id || row?.tournament_id || null,
      team_id: member?.team_id || row?.id || null,
      user_id: member?.user_id || row?.user_id || null,
      profile_id: member?.profile_id || null,
      member_order: Number(member?.member_order || 0),
      created_at: member?.created_at || null,
      updated_at: member?.updated_at || null,
      profile: member?.participant_profiles || null,
    }))
    .sort((left, right) => Number(left.member_order || 0) - Number(right.member_order || 0));

  return {
    id: row?.id || null,
    tournament_id: row?.tournament_id || null,
    user_id: row?.user_id || null,
    team_name: row?.team_name || 'Unnamed Team',
    seed_number: Number.isFinite(Number(row?.seed_number)) ? Number(row.seed_number) : null,
    status: normalizeTournamentTeamStatus(
      row?.status,
      roster.length === TOURNAMENT_TEAM_ROSTER_SIZE
        ? TOURNAMENT_TEAM_STATUS.READY
        : TOURNAMENT_TEAM_STATUS.DRAFT
    ),
    created_at: row?.created_at || null,
    updated_at: row?.updated_at || null,
    roster_count: roster.length,
    roster,
  };
};

const mapTournamentTeamMutationError = (error) => {
  const message = String(error?.message || '').trim();

  if (!message) {
    return new Error('Gagal menyimpan team tournament.');
  }

  if (
    message.includes('Nama team ini sudah digunakan')
    || message.includes('idx_tournament_teams_tournament_team_name_unique')
  ) {
    return new Error('Nama team ini sudah digunakan dalam tournament ini.');
  }

  if (
    message.includes('Seed team ini sudah digunakan')
    || message.includes('idx_tournament_teams_tournament_seed_unique')
  ) {
    return new Error('Seed team ini sudah digunakan dalam tournament ini.');
  }

  if (
    message.includes('sudah digunakan dalam team lain')
    || message.includes('tournament_team_members_unique_profile_per_tournament')
  ) {
    return new Error('Ada pemain yang sudah digunakan dalam team lain untuk tournament ini.');
  }

  if (message.includes('tepat 5 pemain aktif')) {
    return new Error(`Setiap team mesti mempunyai tepat ${TOURNAMENT_TEAM_ROSTER_SIZE} pemain aktif.`);
  }

  return error instanceof Error ? error : new Error(message);
};

const fetchParticipantProfileById = async ({ profileId, userId }) => {
  if (!profileId || !userId) return null;

  const { data, error } = await supabase
    .from('participant_profiles')
    .select(participantProfileSelectFields)
    .eq('id', profileId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return data || null;
};

export const fetchTournamentParticipantProfileById = async ({ profileId, userId }) => {
  const data = await fetchParticipantProfileById({ profileId, userId });
  if (!data?.id) return null;

  const overviewMap = await buildParticipantProfileOverviewMap({
    userId,
    profileRows: [data],
  });

  return {
    ...data,
    ...(overviewMap.get(data.id) || {
      joined_tournaments: 0,
      champion_count: 0,
      latest_result_label: null,
      latest_tournament_name: null,
      match_win_count: 0,
      match_loss_count: 0,
      level: 1,
      xp: 0,
      current_champion_streak: 0,
      best_champion_streak: 0,
      player_title: 'New Challenger',
      player_title_description: 'Still building early tournament history and first key milestones.',
      player_title_tone: 'general',
    }),
  };
};

const fetchParticipantProfileByIgn = async ({ userId, ign }) => {
  const normalizedIgn = normalizeParticipantIgn(ign);
  if (!userId || !normalizedIgn) return null;

  const { data, error } = await supabase
    .from('participant_profiles')
    .select(participantProfileSelectFields)
    .eq('user_id', userId)
    .eq('ign_normalized', normalizedIgn)
    .maybeSingle();

  if (error) throw error;
  return data || null;
};

const selectLatestRunForTournament = (runs = []) => {
  const rows = Array.isArray(runs) ? runs : [];
  if (rows.length === 0) return null;

  return [...rows].sort((left, right) => {
    const leftPriority = left?.status === RUN_STATUS.ARCHIVED ? 1 : 0;
    const rightPriority = right?.status === RUN_STATUS.ARCHIVED ? 1 : 0;
    if (leftPriority !== rightPriority) return leftPriority - rightPriority;
    return new Date(right?.created_at || 0).getTime() - new Date(left?.created_at || 0).getTime();
  })[0];
};

const resolveParticipantHistoryResultLabel = ({ participantSnapshotIgn, tournamentStatus, latestRun }) => {
  const normalizedSnapshotIgn = normalizeParticipantIgn(participantSnapshotIgn);
  const normalizedChampionIgn = normalizeParticipantIgn(latestRun?.champion_name);
  const isChampion = Boolean(
    latestRun?.status === RUN_STATUS.COMPLETED
    && normalizedSnapshotIgn
    && normalizedChampionIgn
    && normalizedSnapshotIgn === normalizedChampionIgn
  );

  if (isChampion) {
    return { label: 'Champion', isChampion: true };
  }

  if (latestRun?.status === RUN_STATUS.COMPLETED) {
    return { label: 'Completed', isChampion: false };
  }

  if (latestRun?.status === RUN_STATUS.PREPARED || latestRun?.status === RUN_STATUS.DRAFT) {
    return { label: 'Ongoing', isChampion: false };
  }

  const fallbackStatus = String(tournamentStatus || '').trim().toLowerCase();
  if (fallbackStatus === 'completed') return { label: 'Completed', isChampion: false };
  if (fallbackStatus === 'ongoing') return { label: 'Ongoing', isChampion: false };
  if (fallbackStatus === 'cancelled') return { label: 'Cancelled', isChampion: false };
  return { label: 'Draft', isChampion: false };
};

const buildTournamentParticipantProfileHistoryMap = async ({
  userId,
  profileIds = [],
}) => {
  const uniqueProfileIds = Array.from(new Set((Array.isArray(profileIds) ? profileIds : []).filter(Boolean)));
  if (!userId || uniqueProfileIds.length === 0) {
    return new Map();
  }

  const { data: participantLinks, error: participantLinksError } = await supabase
    .from('tournament_participants')
    .select(`
      id,
      tournament_id,
      profile_id,
      display_name,
      registration_status,
      payment_status,
      check_in_status,
      created_at
    `)
    .eq('user_id', userId)
    .in('profile_id', uniqueProfileIds)
    .order('created_at', { ascending: false });

  if (participantLinksError) throw participantLinksError;

  const links = Array.isArray(participantLinks) ? participantLinks : [];
  if (links.length === 0) {
    return new Map(uniqueProfileIds.map((profileId) => [profileId, []]));
  }

  const tournamentIds = Array.from(new Set(links.map((row) => row?.tournament_id).filter(Boolean)));

  const [
    { data: tournaments, error: tournamentsError },
    { data: runs, error: runsError },
  ] = await Promise.all([
    supabase
      .from('tournaments')
      .select(`
        id,
        name,
        public_code,
        bracket_type,
        status,
        event_date,
        venue,
        match_format
      `)
      .eq('user_id', userId)
      .in('id', tournamentIds),
    supabase
      .from('tournament_bracket_runs')
      .select(`
        id,
        tournament_id,
        status,
        champion_name,
        completed_at,
        created_at
      `)
      .eq('user_id', userId)
      .in('tournament_id', tournamentIds),
  ]);

  if (tournamentsError) throw tournamentsError;
  if (runsError) throw runsError;

  const tournamentMap = new Map((tournaments || []).map((row) => [row.id, row]));
  const runsByTournamentId = new Map();

  (runs || []).forEach((row) => {
    const tournamentId = row?.tournament_id;
    if (!tournamentId) return;
    if (!runsByTournamentId.has(tournamentId)) {
      runsByTournamentId.set(tournamentId, []);
    }
    runsByTournamentId.get(tournamentId).push(row);
  });

  const historyMap = new Map();

  uniqueProfileIds.forEach((profileId) => {
    const historyRows = links
      .filter((row) => row?.profile_id === profileId)
      .map((row) => {
        const tournament = tournamentMap.get(row.tournament_id) || null;
        const latestRun = selectLatestRunForTournament(runsByTournamentId.get(row.tournament_id) || []);
        const resultMeta = resolveParticipantHistoryResultLabel({
          participantSnapshotIgn: row.display_name,
          tournamentStatus: tournament?.status,
          latestRun,
        });

        return {
          id: row.id,
          tournament_id: row.tournament_id,
          latest_run_id: latestRun?.id || null,
          tournament_name: tournament?.name || 'Unknown Tournament',
          public_code: tournament?.public_code || null,
          bracket_type: tournament?.bracket_type || null,
          tournament_status: tournament?.status || null,
          event_date: tournament?.event_date || null,
          venue: tournament?.venue || null,
          match_format: tournament?.match_format || null,
          joined_at: row.created_at,
          participant_ign_snapshot: row.display_name || '',
          registration_status: row.registration_status || null,
          payment_status: row.payment_status || null,
          check_in_status: row.check_in_status || null,
          latest_run_status: latestRun?.status || null,
          latest_run_completed_at: latestRun?.completed_at || null,
          champion_name: latestRun?.champion_name || null,
          result_label: resultMeta.label,
          is_champion: resultMeta.isChampion,
        };
      })
      .sort((left, right) => new Date(right?.joined_at || 0).getTime() - new Date(left?.joined_at || 0).getTime());

    historyMap.set(profileId, historyRows);
  });

  return historyMap;
};

const buildParticipantProfileMatchStatsMap = async ({
  userId,
  profileIds = [],
  historyMap = new Map(),
}) => {
  const uniqueProfileIds = Array.from(new Set((Array.isArray(profileIds) ? profileIds : []).filter(Boolean)));
  if (!userId || uniqueProfileIds.length === 0) {
    return new Map();
  }

  const relevantRunIds = Array.from(new Set(
    uniqueProfileIds.flatMap((profileId) => (
      (historyMap.get(profileId) || []).map((row) => row?.latest_run_id).filter(Boolean)
    ))
  ));
  const relevantTournamentIds = Array.from(new Set(
    uniqueProfileIds.flatMap((profileId) => (
      (historyMap.get(profileId) || []).map((row) => row?.tournament_id).filter(Boolean)
    ))
  ));

  const [
    { data: bracketMatches, error: bracketMatchesError },
    { data: groupStages, error: groupStagesError },
  ] = await Promise.all([
    relevantRunIds.length > 0
      ? supabase
        .from('tournament_bracket_matches')
        .select(`
          id,
          run_id,
          tournament_id,
          participant_a_name,
          participant_b_name,
          winner_participant_name,
          match_status
        `)
        .eq('user_id', userId)
        .in('run_id', relevantRunIds)
      : Promise.resolve({ data: [], error: null }),
    relevantTournamentIds.length > 0
      ? supabase
        .from('tournament_stages')
        .select(`
          id,
          tournament_id,
          stage_type
        `)
        .eq('user_id', userId)
        .eq('stage_type', 'group_stage')
        .in('tournament_id', relevantTournamentIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (!relevantRunIds.length && !relevantTournamentIds.length) {
    return new Map(uniqueProfileIds.map((profileId) => [profileId, {
      match_win_count: 0,
      match_loss_count: 0,
    }]));
  }

  if (bracketMatchesError) throw bracketMatchesError;
  if (groupStagesError) throw groupStagesError;

  const groupStageIds = Array.from(new Set((groupStages || []).map((stage) => stage?.id).filter(Boolean)));
  const { data: groupMatches, error: groupMatchesError } = groupStageIds.length > 0
    ? await supabase
      .from('tournament_group_matches')
      .select(`
        id,
        stage_id,
        participant_a_id,
        participant_b_id,
        winner_participant_id,
        match_status
      `)
      .eq('user_id', userId)
      .in('stage_id', groupStageIds)
    : { data: [], error: null };

  if (groupMatchesError) throw groupMatchesError;

  const matchesByRunId = new Map();
  (Array.isArray(bracketMatches) ? bracketMatches : []).forEach((match) => {
    const runId = match?.run_id;
    if (!runId) return;
    if (!matchesByRunId.has(runId)) {
      matchesByRunId.set(runId, []);
    }
    matchesByRunId.get(runId).push(match);
  });

  const groupStagesByTournamentId = new Map();
  (Array.isArray(groupStages) ? groupStages : []).forEach((stage) => {
    const tournamentId = stage?.tournament_id;
    if (!tournamentId) return;
    if (!groupStagesByTournamentId.has(tournamentId)) {
      groupStagesByTournamentId.set(tournamentId, []);
    }
    groupStagesByTournamentId.get(tournamentId).push(stage);
  });

  const groupMatchesByStageId = new Map();
  (Array.isArray(groupMatches) ? groupMatches : []).forEach((match) => {
    const stageId = match?.stage_id;
    if (!stageId) return;
    if (!groupMatchesByStageId.has(stageId)) {
      groupMatchesByStageId.set(stageId, []);
    }
    groupMatchesByStageId.get(stageId).push(match);
  });

  return new Map(uniqueProfileIds.map((profileId) => {
    const historyRows = historyMap.get(profileId) || [];
    const countedMatchIds = new Set();
    let matchWinCount = 0;
    let matchLossCount = 0;

    historyRows.forEach((row) => {
      const participantId = row?.id;
      const tournamentId = row?.tournament_id;
      const snapshotIgn = normalizeParticipantIgn(row?.participant_ign_snapshot);
      const latestRunId = row?.latest_run_id;
      if (participantId && tournamentId) {
        (groupStagesByTournamentId.get(tournamentId) || []).forEach((stage) => {
          (groupMatchesByStageId.get(stage.id) || []).forEach((match) => {
            const matchId = match?.id ? `group:${match.id}` : null;
            if (!matchId || countedMatchIds.has(matchId)) return;

            const matchStatus = String(match?.match_status || '').trim().toLowerCase();
            const winnerParticipantId = match?.winner_participant_id || null;
            if (matchStatus !== GROUP_STAGE_MATCH_STATUS.COMPLETED || !winnerParticipantId) return;

            const isParticipantInMatch = participantId === match?.participant_a_id || participantId === match?.participant_b_id;
            if (!isParticipantInMatch) return;

            countedMatchIds.add(matchId);
            if (winnerParticipantId === participantId) {
              matchWinCount += 1;
            } else {
              matchLossCount += 1;
            }
          });
        });
      }

      if (!snapshotIgn || !latestRunId) return;

      (matchesByRunId.get(latestRunId) || []).forEach((match) => {
        const matchId = match?.id ? `bracket:${match.id}` : null;
        if (!matchId || countedMatchIds.has(matchId)) return;

        const matchStatus = String(match?.match_status || '').trim();
        const winnerIgn = normalizeParticipantIgn(match?.winner_participant_name);
        if (matchStatus !== MATCH_STATUS.COMPLETED || !winnerIgn) return;

        const participantAIgn = normalizeParticipantIgn(match?.participant_a_name);
        const participantBIgn = normalizeParticipantIgn(match?.participant_b_name);
        const isParticipantInMatch = snapshotIgn === participantAIgn || snapshotIgn === participantBIgn;
        if (!isParticipantInMatch) return;

        countedMatchIds.add(matchId);
        if (winnerIgn === snapshotIgn) {
          matchWinCount += 1;
        } else {
          matchLossCount += 1;
        }
      });
    });

    return [profileId, {
      match_win_count: matchWinCount,
      match_loss_count: matchLossCount,
    }];
  }));
};

const buildParticipantProfileOverviewMap = async ({
  userId,
  profileRows = [],
  dateFilter = 'all',
}) => {
  const rows = Array.isArray(profileRows) ? profileRows : [];
  const uniqueProfileIds = Array.from(new Set(rows.map((row) => row?.id).filter(Boolean)));
  if (!userId || uniqueProfileIds.length === 0) {
    return new Map();
  }

  const normalizedDateFilter = normalizeTournamentPlayerDateFilter(dateFilter);

  const [
    historyMap,
    { data: gamifyStats, error: gamifyStatsError },
  ] = await Promise.all([
    buildTournamentParticipantProfileHistoryMap({
      userId,
      profileIds: uniqueProfileIds,
    }),
    supabase
      .from('participant_profile_stats')
      .select(participantProfileStatsSelectFields)
      .eq('user_id', userId)
      .in('profile_id', uniqueProfileIds),
  ]);

  if (gamifyStatsError) throw gamifyStatsError;

  const filteredHistoryMap = new Map(
    uniqueProfileIds.map((profileId) => [profileId, filterTournamentPlayerHistoryByDateFilter({
      history: historyMap.get(profileId) || [],
      dateFilter: normalizedDateFilter,
    })])
  );

  const matchStatsMap = await buildParticipantProfileMatchStatsMap({
    userId,
    profileIds: uniqueProfileIds,
    historyMap: filteredHistoryMap,
  });

  const gamifyStatsMap = new Map(
    (Array.isArray(gamifyStats) ? gamifyStats : []).map((row) => [row.profile_id, row])
  );

  return new Map(uniqueProfileIds.map((profileId) => {
    const historyRows = filteredHistoryMap.get(profileId) || [];
    const statsRow = gamifyStatsMap.get(profileId) || null;
    const matchStats = matchStatsMap.get(profileId) || {
      match_win_count: statsRow?.match_win_count ?? 0,
      match_loss_count: statsRow?.match_loss_count ?? 0,
    };
    const summaryWithMatchStats = buildTournamentPlayerSummary({
      history: historyRows,
      matchStats,
    });
    const progressionWithMatchStats = buildTournamentPlayerProgression(summaryWithMatchStats);
    const isPersistentStatsAligned = statsRow
      ? doesGamifyStatsMatchSummary(statsRow, summaryWithMatchStats)
      : false;
    const archetype = deriveTournamentPlayerArchetype({
      summary: summaryWithMatchStats,
      progression: progressionWithMatchStats,
    });

    return [profileId, {
      joined_tournaments: summaryWithMatchStats.totalJoined,
      champion_count: summaryWithMatchStats.championCount,
      latest_result_label: summaryWithMatchStats.latestResultLabel,
      latest_tournament_name: summaryWithMatchStats.latestTournamentName,
      last_joined_at: summaryWithMatchStats.latestJoin,
      match_win_count: matchStats.match_win_count,
      match_loss_count: matchStats.match_loss_count,
      level: isPersistentStatsAligned ? statsRow?.level : progressionWithMatchStats.level,
      xp: isPersistentStatsAligned ? statsRow?.xp : progressionWithMatchStats.xp,
      current_champion_streak: isPersistentStatsAligned
        ? statsRow?.current_champion_streak
        : summaryWithMatchStats.currentChampionStreak,
      best_champion_streak: isPersistentStatsAligned
        ? statsRow?.best_champion_streak
        : summaryWithMatchStats.bestChampionStreak,
      player_title: archetype.label,
      player_title_description: archetype.description,
      player_title_tone: archetype.tone,
    }];
  }));
};

const logParticipantGamifySyncWarning = ({
  userId,
  profileIds = [],
  source,
  error,
}) => {
  console.warn('[TournamentPlayerGamify] Failed to sync participant gamify state.', {
    userId,
    profileIds,
    source: source || 'unknown',
    message: error?.message || String(error || ''),
  });
};

const syncParticipantProfileGamifyState = async ({
  userId,
  profileIds = [],
  sourceTournamentId = null,
  sourceRunId = null,
}) => {
  const uniqueProfileIds = Array.from(new Set((Array.isArray(profileIds) ? profileIds : []).filter(Boolean)));
  if (!userId || uniqueProfileIds.length === 0) {
    return {
      stats: [],
      badges: [],
    };
  }

  const { data: profiles, error: profilesError } = await supabase
    .from('participant_profiles')
    .select(participantProfileSelectFields)
    .eq('user_id', userId)
    .in('id', uniqueProfileIds);

  if (profilesError) throw profilesError;

  const profileRows = Array.isArray(profiles) ? profiles : [];
  if (profileRows.length === 0) {
    return {
      stats: [],
      badges: [],
    };
  }

  const historyMap = await buildTournamentParticipantProfileHistoryMap({
    userId,
    profileIds: profileRows.map((row) => row.id),
  });
  const matchStatsMap = await buildParticipantProfileMatchStatsMap({
    userId,
    profileIds: profileRows.map((row) => row.id),
    historyMap,
  });

  const timestamp = new Date().toISOString();
  const summaryByProfileId = new Map(profileRows.map((profile) => {
    const historyRows = historyMap.get(profile.id) || [];
    const matchStats = matchStatsMap.get(profile.id) || {
      match_win_count: 0,
      match_loss_count: 0,
    };
    const summary = buildTournamentPlayerSummary({
      history: historyRows,
      profile,
      matchStats,
    });
    return [profile.id, summary];
  }));

  const statsPayload = profileRows.map((profile) => {
    const summary = summaryByProfileId.get(profile.id);
    const progression = buildTournamentPlayerProgression(summary);

    return {
      profile_id: profile.id,
      user_id: userId,
      joined_tournaments_count: summary.totalJoined,
      completed_tournaments_count: summary.completedCount,
      champion_count: summary.championCount,
      match_win_count: summary.matchWinCount,
      match_loss_count: summary.matchLossCount,
      current_champion_streak: summary.currentChampionStreak,
      best_champion_streak: summary.bestChampionStreak,
      xp: progression.xp,
      level: progression.level,
      last_joined_at: summary.latestJoin,
      last_synced_at: timestamp,
    };
  });

  const { data: syncedStats, error: syncedStatsError } = await supabase
    .from('participant_profile_stats')
    .upsert(statsPayload)
    .select(participantProfileStatsSelectFields);

  if (syncedStatsError) throw syncedStatsError;

  const badgePayload = profileRows.flatMap((profile) => {
    const summary = summaryByProfileId.get(profile.id);

    return PLAYER_MILESTONE_DEFINITIONS
      .filter((definition) => definition.isUnlocked(summary))
      .map((definition) => ({
        profile_id: profile.id,
        user_id: userId,
        badge_key: definition.key,
        badge_label: definition.label,
        unlocked_at: timestamp,
        source_tournament_id: sourceTournamentId,
        source_run_id: sourceRunId,
        metadata_json: {
          description: definition.description,
          summary_snapshot: {
            total_joined: summary.totalJoined,
            completed_count: summary.completedCount,
            champion_count: summary.championCount,
            match_win_count: summary.matchWinCount,
            match_loss_count: summary.matchLossCount,
            current_champion_streak: summary.currentChampionStreak,
            best_champion_streak: summary.bestChampionStreak,
          },
        },
      }));
  });

  let syncedBadges = [];
  if (badgePayload.length > 0) {
    const { data, error } = await supabase
      .from('participant_profile_badges')
      .upsert(badgePayload, {
        onConflict: 'user_id,profile_id,badge_key',
        ignoreDuplicates: true,
      })
      .select(`
        id,
        profile_id,
        user_id,
        badge_key,
        badge_label,
        unlocked_at,
        source_tournament_id,
        source_run_id,
        metadata_json,
        created_at
      `);

    if (error) throw error;
    syncedBadges = Array.isArray(data) ? data : [];
  }

  return {
    stats: Array.isArray(syncedStats) ? syncedStats : [],
    badges: syncedBadges,
  };
};

const touchParticipantProfileLastJoinedAt = async ({ profileId, userId }) => {
  if (!profileId || !userId) return null;

  const { data, error } = await supabase
    .from('participant_profiles')
    .update({ last_joined_at: new Date().toISOString() })
    .eq('id', profileId)
    .eq('user_id', userId)
    .select(participantProfileSelectFields)
    .single();

  if (error) throw error;
  return data;
};

const updateParticipantProfileSearchMetadata = async ({
  profileId,
  userId,
  fullName,
  phoneNumber,
}) => {
  if (!profileId || !userId) return null;

  const normalizedFullName = String(fullName || '').trim().replace(/\s+/g, ' ') || null;
  const normalizedPhoneNumber = String(phoneNumber || '').trim() || null;
  if (!normalizedFullName && !normalizedPhoneNumber) return null;

  const { data: currentProfile, error: currentProfileError } = await supabase
    .from('participant_profiles')
    .select(participantProfileSelectFields)
    .eq('id', profileId)
    .eq('user_id', userId)
    .maybeSingle();

  if (currentProfileError) throw currentProfileError;
  if (!currentProfile?.id) return null;

  const payload = {};
  if (!currentProfile.full_name && normalizedFullName) {
    payload.full_name = normalizedFullName;
  }
  if (!currentProfile.phone_number && normalizedPhoneNumber) {
    payload.phone_number = normalizedPhoneNumber;
  }

  if (Object.keys(payload).length === 0) {
    return currentProfile;
  }

  const { data, error } = await supabase
    .from('participant_profiles')
    .update(payload)
    .eq('id', profileId)
    .eq('user_id', userId)
    .select(participantProfileSelectFields)
    .single();

  if (error) throw error;
  return data;
};

const createParticipantProfile = async ({
  userId,
  ign,
  fullName,
  phoneNumber,
}) => {
  const trimmedIgn = assertValidParticipantIgn(ign);
  const normalizedIgn = normalizeParticipantIgn(trimmedIgn);

  const payload = {
    user_id: userId,
    ign: trimmedIgn,
    ign_normalized: normalizedIgn,
    full_name: String(fullName || '').trim().replace(/\s+/g, ' ') || null,
    phone_number: String(phoneNumber || '').trim() || null,
    last_joined_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('participant_profiles')
    .insert(payload)
    .select(participantProfileSelectFields)
    .single();

  if (error) {
    const isDuplicateIgn = error.code === '23505' || String(error.message || '').includes('idx_participant_profiles_user_ign_unique');
    if (isDuplicateIgn) {
      const existingProfile = await fetchParticipantProfileByIgn({ userId, ign: trimmedIgn });
      if (existingProfile) {
        const enrichedProfile = await updateParticipantProfileSearchMetadata({
          profileId: existingProfile.id,
          userId,
          fullName,
          phoneNumber,
        });
        return enrichedProfile || existingProfile;
      }
    }
    throw error;
  }

  return data;
};

const assertParticipantNotAlreadyInTournament = async ({
  tournamentId,
  userId,
  ign,
  profileId,
  excludeParticipantId = null,
}) => {
  if (!tournamentId || !userId) return;

  const { data, error } = await supabase
    .from('tournament_participants')
    .select('id, profile_id, display_name')
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .limit(500);

  if (error) throw error;
  const duplicateParticipant = findDuplicateTournamentParticipant({
    participants: data || [],
    ign,
    profileId,
    excludeParticipantId,
  });

  if (duplicateParticipant?.id) {
    throw new Error('Peserta IGN ini sudah wujud dalam tournament ini.');
  }
};

const resolveParticipantProfileForCreate = async ({
  tournamentId,
  userId,
  values,
}) => {
  const requestedProfileId = String(values?.participant_profile_id || '').trim() || null;
  const rawIgn = assertValidParticipantIgn(values?.display_name || values?.ign || '');

  let participantProfile = null;

  if (requestedProfileId) {
    participantProfile = await fetchParticipantProfileById({
      profileId: requestedProfileId,
      userId,
    });

    if (!participantProfile?.id) {
      throw new Error('Rekod peserta tidak ditemui.');
    }
  } else {
    participantProfile = await createParticipantProfile({
      userId,
      ign: rawIgn,
      fullName: values?.full_name,
      phoneNumber: values?.phone_number,
    });
  }

  await assertParticipantNotAlreadyInTournament({
    tournamentId,
    userId,
    ign: participantProfile.ign,
    profileId: participantProfile.id,
  });

  return participantProfile;
};

const logRunAuditEvent = async ({
  tournamentId,
  userId,
  runId = null,
  snapshotId = null,
  eventType,
  eventNote = null,
  metadata = {},
}) => {
  const payload = {
    tournament_id: tournamentId,
    user_id: userId,
    run_id: runId,
    snapshot_id: snapshotId,
    event_type: String(eventType || '').trim(),
    event_note: eventNote ? String(eventNote) : null,
    metadata_json: metadata && typeof metadata === 'object' ? metadata : {},
  };

  const { error } = await supabase
    .from('tournament_run_audit_events')
    .insert(payload);

  if (error) throw error;
};

const logTournamentStatusSyncWarning = ({
  tournamentId,
  userId,
  source,
  runStatus,
  nextStatus,
  error,
}) => {
  console.warn('[TournamentStatusSync] Failed to sync tournaments.status after run transition.', {
    tournamentId,
    userId,
    source: source || 'unknown',
    runStatus: String(runStatus || '').trim() || null,
    nextStatus: String(nextStatus || '').trim() || null,
    message: error?.message || String(error || ''),
  });
};

const syncTournamentStatusFromRunTransition = async ({
  tournamentId,
  userId,
  runStatus,
  fallbackTournamentStatus,
}) => {
  const statusValue = deriveTournamentStatusFromRunStatus(runStatus, fallbackTournamentStatus);
  if (!statusValue) return null;

  const { data, error } = await supabase
    .from('tournaments')
    .update({ status: statusValue })
    .eq('id', tournamentId)
    .eq('user_id', userId)
    .select('id, status')
    .single();

  if (error) throw error;

  return data;
};

const updateTournamentStageStatus = async ({
  stageId,
  userId,
  status,
}) => {
  if (!stageId || !userId || !status) return null;

  const { data, error } = await supabase
    .from('tournament_stages')
    .update({ status })
    .eq('id', stageId)
    .eq('user_id', userId)
    .select(tournamentStageSelectFields)
    .single();

  if (error) throw error;
  return data;
};

const patchTournamentStageSettings = async ({
  stageId,
  userId,
  mutate,
}) => {
  const stage = await fetchTournamentStageById({ stageId, userId });
  if (!stage?.id) {
    throw new Error('Stage tournament tidak ditemui.');
  }

  const nextSettings = typeof mutate === 'function'
    ? mutate(stage.settings_json || {})
    : (stage.settings_json || {});

  const { data, error } = await supabase
    .from('tournament_stages')
    .update({ settings_json: nextSettings || {} })
    .eq('id', stageId)
    .eq('user_id', userId)
    .select(tournamentStageSelectFields)
    .single();

  if (error) throw error;
  return data;
};

const patchTournamentGroupPoolSettings = async ({
  poolId,
  stageId,
  userId,
  mutate,
}) => {
  const { data: pool, error: poolError } = await supabase
    .from('tournament_group_pools')
    .select(tournamentGroupPoolSelectFields)
    .eq('id', poolId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .single();

  if (poolError) throw poolError;

  const nextSettings = typeof mutate === 'function'
    ? mutate(pool.settings_json || {})
    : (pool.settings_json || {});

  const { data, error } = await supabase
    .from('tournament_group_pools')
    .update({ settings_json: nextSettings || {} })
    .eq('id', poolId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .select(tournamentGroupPoolSelectFields)
    .single();

  if (error) throw error;
  return data;
};

const patchTournamentTeamGroupPoolSettings = async ({
  poolId,
  stageId,
  userId,
  mutate,
}) => {
  const { data: pool, error: poolError } = await supabase
    .from('tournament_team_group_pools')
    .select(tournamentTeamGroupPoolSelectFields)
    .eq('id', poolId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .single();

  if (poolError) throw poolError;

  const nextSettings = typeof mutate === 'function'
    ? mutate(pool.settings_json || {})
    : (pool.settings_json || {});

  const { data, error } = await supabase
    .from('tournament_team_group_pools')
    .update({ settings_json: nextSettings || {} })
    .eq('id', poolId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .select(tournamentTeamGroupPoolSelectFields)
    .single();

  if (error) throw error;
  return data;
};

const clearTournamentGroupQualificationReview = async ({
  stageId,
  userId,
}) => patchTournamentStageSettings({
  stageId,
  userId,
  mutate: (currentSettings) => ({
    ...(currentSettings || {}),
    qualification_review: null,
  }),
});

const clearTournamentTeamGroupQualificationReview = async ({
  stageId,
  userId,
}) => patchTournamentStageSettings({
  stageId,
  userId,
  mutate: (currentSettings) => ({
    ...(currentSettings || {}),
    qualification_review: null,
  }),
});

const archivePreparedRunRows = async ({
  tournamentId,
  userId,
  note,
  metadata,
}) => {
  const { data: preparedRuns, error: preparedRunsError } = await supabase
    .from('tournament_bracket_runs')
    .select('id, snapshot_id, status')
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .eq('status', RUN_STATUS.PREPARED);
  if (preparedRunsError) throw preparedRunsError;

  const runs = Array.isArray(preparedRuns) ? preparedRuns : [];
  if (runs.length === 0) return [];

  const runIds = runs.map((run) => run.id);
  const { error: archiveRunsError } = await supabase
    .from('tournament_bracket_runs')
    .update({ status: RUN_STATUS.ARCHIVED })
    .in('id', runIds)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId);
  if (archiveRunsError) throw archiveRunsError;

  for (const run of runs) {
    await logRunAuditEvent({
      tournamentId,
      userId,
      runId: run.id,
      snapshotId: run.snapshot_id || null,
      eventType: RUN_AUDIT_EVENT_TYPE.RUN_ARCHIVED,
      eventNote: note || 'Run archived.',
      metadata: {
        archived_status_from: run.status || RUN_STATUS.PREPARED,
        ...(metadata || {}),
      },
    });
  }

  return runs;
};

export const fetchTournamentTemplates = async () => {
  const { data, error } = await supabase
    .from('tournament_templates')
    .select('*')
    .eq('is_active', true)
    .order('name', { ascending: true });

  if (error) throw error;

  const rows = Array.isArray(data) ? data : [];
  return rows.sort((left, right) => {
    if (left.slug === 'custom') return 1;
    if (right.slug === 'custom') return -1;
    return String(left.name || '').localeCompare(String(right.name || ''));
  });
};

export const fetchTournamentsByUser = async (userId) => {
  const { data, error } = await supabase
    .from('tournaments')
    .select(`
      id,
      user_id,
      template_id,
      name,
      slug,
      public_code,
      short_code,
      category,
      competition_mode,
      bracket_type,
      status,
      event_date,
      venue,
      entry_fee,
      max_players,
      match_format,
      round_time_minutes,
      settings_json,
      notes,
      created_at,
      updated_at,
      tournament_templates (
        id,
        slug,
        name,
        category
      )
    `)
    .eq('user_id', userId)
    .order('event_date', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchTournamentById = async ({ tournamentId, userId }) => {
  const { data, error } = await supabase
    .from('tournaments')
    .select(`
      id,
      user_id,
      template_id,
      name,
      slug,
      public_code,
      short_code,
      category,
      competition_mode,
      bracket_type,
      status,
      event_date,
      venue,
      entry_fee,
      max_players,
      match_format,
      round_time_minutes,
      settings_json,
      notes,
      created_at,
      updated_at,
      tournament_templates (
        id,
        slug,
        name,
        category,
        description,
        config_json
      )
    `)
    .eq('id', tournamentId)
    .eq('user_id', userId)
    .single();

  if (error) throw error;
  return data;
};

export const fetchTournamentStages = async ({ tournamentId, userId }) => {
  if (!tournamentId || !userId) return [];

  const { data, error } = await supabase
    .from('tournament_stages')
    .select(tournamentStageSelectFields)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .order('stage_order', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchTournamentGroupPools = async ({ stageId, userId }) => {
  if (!stageId || !userId) return [];

  const { data, error } = await supabase
    .from('tournament_group_pools')
    .select(tournamentGroupPoolSelectFields)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .order('pool_order', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchTournamentGroupPoolMembers = async ({ stageId, userId }) => {
  if (!stageId || !userId) return [];

  const { data, error } = await supabase
    .from('tournament_group_pool_members')
    .select(tournamentGroupPoolMemberSelectFields)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchTournamentGroupMatches = async ({ stageId, userId }) => {
  if (!stageId || !userId) return [];

  const { data, error } = await supabase
    .from('tournament_group_matches')
    .select(tournamentGroupMatchSelectFields)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .order('round_index', { ascending: true })
    .order('match_index', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchTournamentTeamGroupPools = async ({ stageId, userId }) => {
  if (!stageId || !userId) return [];

  const { data, error } = await supabase
    .from('tournament_team_group_pools')
    .select(tournamentTeamGroupPoolSelectFields)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .order('pool_order', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchTournamentTeamGroupPoolMembers = async ({ stageId, userId }) => {
  if (!stageId || !userId) return [];

  const { data, error } = await supabase
    .from('tournament_team_group_pool_members')
    .select(tournamentTeamGroupPoolMemberSelectFields)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchTournamentTeamGroupMatches = async ({ stageId, userId }) => {
  if (!stageId || !userId) return [];

  const { data, error } = await supabase
    .from('tournament_team_group_matches')
    .select(tournamentTeamGroupMatchSelectFields)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .order('round_index', { ascending: true })
    .order('match_index', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

const fetchTournamentStageById = async ({ stageId, userId }) => {
  if (!stageId || !userId) return null;

  const { data, error } = await supabase
    .from('tournament_stages')
    .select(tournamentStageSelectFields)
    .eq('id', stageId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return data || null;
};

const fetchTournamentStageContext = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const [tournament, stage, pools, poolMembers, groupMatches, participants, latestRun] = await Promise.all([
    fetchTournamentById({ tournamentId, userId }),
    fetchTournamentStageById({ stageId, userId }),
    fetchTournamentGroupPools({ stageId, userId }),
    fetchTournamentGroupPoolMembers({ stageId, userId }),
    fetchTournamentGroupMatches({ stageId, userId }),
    fetchTournamentParticipants({ tournamentId, userId }),
    fetchLatestTournamentBracketRun({ tournamentId, userId }),
  ]);

  return {
    tournament,
    stage,
    pools,
    poolMembers,
    groupMatches,
    participants,
    latestRun,
  };
};

const fetchTournamentTeamStageContext = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const [tournament, stage, pools, poolMembers, groupMatches, teams, latestRun] = await Promise.all([
    fetchTournamentById({ tournamentId, userId }),
    fetchTournamentStageById({ stageId, userId }),
    fetchTournamentTeamGroupPools({ stageId, userId }),
    fetchTournamentTeamGroupPoolMembers({ stageId, userId }),
    fetchTournamentTeamGroupMatches({ stageId, userId }),
    fetchTournamentTeams({ tournamentId, userId }),
    fetchLatestTournamentTeamBracketRun({ tournamentId, userId }),
  ]);

  return {
    tournament,
    stage,
    pools,
    poolMembers,
    groupMatches,
    teams,
    latestRun,
  };
};

export const fetchTournamentGroupStageSummary = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const {
    tournament,
    stage,
    pools,
    poolMembers,
    groupMatches,
    participants,
    latestRun,
  } = await fetchTournamentStageContext({
    tournamentId,
    stageId,
    userId,
  });

  const settings = normalizeTournamentGroupStageSettings(tournament?.settings_json, tournament);
  const standings = calculateGroupStageStandings({
    pools,
    poolMembers,
    matches: groupMatches,
    participants,
  });
  const qualifiers = buildGroupQualificationPreview({
    standings,
    qualifiersPerGroup: settings.qualifiers_per_group,
  });
  const readiness = validateGroupQualificationReadiness({
    standings,
    qualifiers,
  });
  const qualificationReview = stage?.settings_json?.qualification_review || null;
  const qualificationSignature = buildGroupQualificationSignature(qualifiers);
  const reviewConfirmed = Boolean(
    qualificationReview?.confirmed_at
    && qualificationReview?.qualification_signature
    && qualificationReview.qualification_signature === qualificationSignature
  );

  return {
    tournament,
    stage,
    participants,
    settings,
    standings,
    qualifiers,
    readiness: {
      ...readiness,
      knockoutAlreadyGenerated: Boolean(latestRun?.id),
      reviewConfirmed,
      qualificationSignature,
      qualificationReview,
    },
  };
};

export const fetchTournamentTeamGroupStageSummary = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const {
    tournament,
    stage,
    pools,
    poolMembers,
    groupMatches,
    teams,
    latestRun,
  } = await fetchTournamentTeamStageContext({
    tournamentId,
    stageId,
    userId,
  });

  const settings = normalizeTournamentTeamGroupStageSettings(tournament?.settings_json, tournament);
  const standings = calculateTeamGroupStageStandings({
    pools,
    poolMembers,
    matches: groupMatches,
    teams,
  });
  const qualifiers = buildTeamGroupQualificationPreview({
    standings,
    qualifiersPerGroup: settings.qualifiers_per_group,
  });
  const readiness = validateTeamGroupQualificationReadiness({
    standings,
    qualifiers,
  });
  const qualificationReview = stage?.settings_json?.qualification_review || null;
  const qualificationSignature = buildTeamGroupQualificationSignature(qualifiers);
  const reviewConfirmed = Boolean(
    qualificationReview?.confirmed_at
    && qualificationReview?.qualification_signature
    && qualificationReview.qualification_signature === qualificationSignature
  );

  return {
    tournament,
    stage,
    teams,
    settings,
    standings,
    qualifiers,
    readiness: {
      ...readiness,
      knockoutAlreadyGenerated: Boolean(latestRun?.id),
      reviewConfirmed,
      qualificationSignature,
      qualificationReview,
    },
  };
};

export const fetchPublicTournamentViewByCode = async ({ publicCode }) => {
  const normalizedPublicCode = String(publicCode || '').trim().toLowerCase();
  if (!normalizedPublicCode) {
    throw new Error('Invalid tournament public code.');
  }

  const { data, error } = await supabase
    .rpc('get_tournament_public_view', { p_public_code: normalizedPublicCode });

  if (error) throw error;

  return resolvePublicTournamentViewModel(data, normalizedPublicCode);
};

export const fetchTournamentTeams = async ({ tournamentId, userId }) => {
  if (!tournamentId || !userId) return [];

  const { data, error } = await supabase
    .from('tournament_teams')
    .select(tournamentTeamSelectFields)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .order('seed_number', { ascending: true, nullsFirst: false })
    .order('team_name', { ascending: true });

  if (error) throw error;

  return (Array.isArray(data) ? data : [])
    .map(normalizeTournamentTeamRow)
    .sort((left, right) => {
      const leftSeed = Number.isFinite(Number(left?.seed_number)) ? Number(left.seed_number) : Number.MAX_SAFE_INTEGER;
      const rightSeed = Number.isFinite(Number(right?.seed_number)) ? Number(right.seed_number) : Number.MAX_SAFE_INTEGER;
      if (leftSeed !== rightSeed) return leftSeed - rightSeed;
      return String(left?.team_name || '').localeCompare(String(right?.team_name || ''));
    });
};

const assertTeamTournamentContext = async ({ tournamentId, userId }) => {
  const tournament = await fetchTournamentById({ tournamentId, userId });
  if (!tournament?.id) {
    throw new Error('Tournament tidak ditemui.');
  }
  if (
    normalizeTournamentCompetitionMode(
      tournament?.competition_mode,
      TOURNAMENT_COMPETITION_MODE.INDIVIDUAL
    ) !== TOURNAMENT_COMPETITION_MODE.TEAM
  ) {
    throw new Error('Tournament ini tidak menggunakan mode team.');
  }
  return tournament;
};

const assertTeamBracketTournamentContext = async ({ tournamentId, userId }) => {
  const tournament = await assertTeamTournamentContext({ tournamentId, userId });
  if (String(tournament?.bracket_type || '').trim() !== 'single_elimination') {
    throw new Error('Team bracket v1 hanya menyokong Single Elimination.');
  }

  return tournament;
};

const assertTeamSingleEliminationTournamentContext = async ({ tournamentId, userId }) => {
  const tournament = await assertTeamBracketTournamentContext({ tournamentId, userId });
  const stageFlow = normalizeTournamentStageFlow(
    tournament?.settings_json?.stage_flow,
    TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION
  );

  if (stageFlow !== TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION) {
    throw new Error('Bracket team ini dijana melalui group-stage handoff. Selesaikan setup di tab Groups dahulu.');
  }

  return tournament;
};

const fetchTournamentTeamBracketStage = async ({ tournamentId, userId, tournament = null }) => {
  const safeTournament = tournament?.id
    ? tournament
    : await fetchTournamentById({ tournamentId, userId });

  if (!safeTournament?.id) {
    throw new Error('Tournament tidak ditemui.');
  }

  const stages = await ensureTournamentStages({
    tournament: safeTournament,
    userId,
  });

  const knockoutStage = (Array.isArray(stages) ? stages : []).find((stage) => (
    stage?.stage_type === TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION
  )) || null;

  if (!knockoutStage?.id) {
    throw new Error('Single elimination stage untuk tournament team ini tidak ditemui.');
  }

  return knockoutStage;
};

const assertTeamGroupStageTournamentContext = async ({ tournamentId, userId }) => {
  const tournament = await assertTeamBracketTournamentContext({ tournamentId, userId });
  const stageFlow = normalizeTournamentStageFlow(
    tournament?.settings_json?.stage_flow,
    TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION
  );

  if (stageFlow !== TOURNAMENT_STAGE_FLOW.GROUP_TO_SINGLE_ELIMINATION) {
    throw new Error('Tournament team ini tidak menggunakan flow Group Stage + Single Elimination.');
  }

  return tournament;
};

const assertTournamentTeamGroupStageEditable = async ({
  stageId,
  userId,
}) => {
  const stage = await fetchTournamentStageById({ stageId, userId });
  if (!stage?.id) {
    throw new Error('Stage group team tidak ditemui.');
  }

  const latestRun = await fetchLatestTournamentTeamBracketRun({
    tournamentId: stage.tournament_id,
    userId,
  });

  if (latestRun?.id) {
    throw new Error('Team group stage sudah dikunci selepas knockout stage dijana.');
  }

  return stage;
};

const fetchTournamentTeamGroupStage = async ({ tournamentId, userId, tournament = null }) => {
  const safeTournament = tournament?.id
    ? tournament
    : await fetchTournamentById({ tournamentId, userId });

  if (!safeTournament?.id) {
    throw new Error('Tournament tidak ditemui.');
  }

  const stages = await ensureTournamentStages({
    tournament: safeTournament,
    userId,
  });

  const groupStage = (Array.isArray(stages) ? stages : []).find((stage) => (
    stage?.stage_type === TOURNAMENT_STAGE_TYPE.GROUP_STAGE
  )) || null;

  if (!groupStage?.id) {
    throw new Error('Group stage untuk tournament team ini tidak ditemui.');
  }

  return groupStage;
};

const assertTournamentTeamRosterEditable = async ({ tournamentId, userId }) => {
  const tournament = await assertTeamTournamentContext({ tournamentId, userId });
  const stageFlow = normalizeTournamentStageFlow(
    tournament?.settings_json?.stage_flow,
    TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION
  );
  const stages = await ensureTournamentStages({ tournament, userId });
  const singleEliminationStage = (Array.isArray(stages) ? stages : []).find((stage) => (
    stage?.stage_type === TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION
  )) || null;

  if (!singleEliminationStage?.id) {
    return tournament;
  }

  const latestPreparedOrCompletedRun = await fetchLatestTournamentTeamBracketRun({
    tournamentId,
    userId,
  });

  if (stageFlow === TOURNAMENT_STAGE_FLOW.GROUP_TO_SINGLE_ELIMINATION) {
    const groupStage = (Array.isArray(stages) ? stages : []).find((stage) => (
      stage?.stage_type === TOURNAMENT_STAGE_TYPE.GROUP_STAGE
    )) || null;

    if (groupStage?.id) {
      const groupMatches = await fetchTournamentTeamGroupMatches({
        stageId: groupStage.id,
        userId,
      });

      if (groupMatches.length > 0) {
        throw new Error('Roster team sudah dikunci selepas team group matches dijana. Reset engine group/team dahulu atau buat tournament baru.');
      }
    }
  }

  if (!latestPreparedOrCompletedRun?.id) {
    return tournament;
  }

  if (stageFlow !== TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION) {
    throw new Error('Roster team tidak boleh diubah selepas engine team playoff/group dimulakan.');
  }

  if (String(latestPreparedOrCompletedRun.status || '').trim() === RUN_STATUS.COMPLETED) {
    throw new Error('Roster team sudah dikunci kerana team bracket telah difinalkan.');
  }

  throw new Error('Roster team sudah dikunci selepas bracket structure dijana. Selesaikan bracket ini dahulu atau buat tournament baru.');
};

const assertTournamentTeamProfilesExist = async ({ userId, profileIds }) => {
  const uniqueProfileIds = sanitizeTournamentTeamProfileIds(profileIds);
  if (uniqueProfileIds.length === 0) {
    throw new Error(`Setiap team mesti mempunyai tepat ${TOURNAMENT_TEAM_ROSTER_SIZE} pemain aktif.`);
  }

  const { data, error } = await supabase
    .from('participant_profiles')
    .select(participantProfileSelectFields)
    .eq('user_id', userId)
    .in('id', uniqueProfileIds);

  if (error) throw error;

  const rows = Array.isArray(data) ? data : [];
  if (rows.length !== uniqueProfileIds.length) {
    throw new Error('Semua ahli roster mesti datang daripada registry pemain anda.');
  }

  return rows;
};

export const createTournamentTeam = async ({
  tournamentId,
  userId,
  values,
}) => {
  const tournament = await assertTournamentTeamRosterEditable({ tournamentId, userId });
  const { teamName, profileIds } = assertValidTournamentTeamPayload({
    teamName: values?.team_name,
    profileIds: values?.profile_ids,
  });

  await assertTournamentTeamProfilesExist({
    userId,
    profileIds,
  });

  const existingTeams = await fetchTournamentTeams({ tournamentId, userId });
  if (existingTeams.length >= Number(tournament?.max_players || 0)) {
    throw new Error('Max teams sudah dicapai untuk tournament ini.');
  }

  const normalizedSeedNumber = normalizeTournamentTeamSeedNumber(values?.seed_number);

  try {
    const { data, error } = await supabase
      .rpc('create_tournament_team', {
        p_tournament_id: tournamentId,
        p_team_name: teamName,
        p_seed_number: normalizedSeedNumber,
        p_profile_ids: profileIds,
      });

    if (error) throw error;

    const teams = await fetchTournamentTeams({ tournamentId, userId });
    return teams.find((team) => team.id === data) || null;
  } catch (error) {
    throw mapTournamentTeamMutationError(error);
  }
};

export const updateTournamentTeam = async ({
  tournamentId,
  teamId,
  userId,
  values,
}) => {
  await assertTournamentTeamRosterEditable({ tournamentId, userId });
  const { teamName, profileIds } = assertValidTournamentTeamPayload({
    teamName: values?.team_name,
    profileIds: values?.profile_ids,
  });

  await assertTournamentTeamProfilesExist({
    userId,
    profileIds,
  });

  const normalizedSeedNumber = normalizeTournamentTeamSeedNumber(values?.seed_number);

  try {
    const { data, error } = await supabase
      .rpc('update_tournament_team', {
        p_team_id: teamId,
        p_team_name: teamName,
        p_seed_number: normalizedSeedNumber,
        p_profile_ids: profileIds,
      });

    if (error) throw error;

    const teams = await fetchTournamentTeams({ tournamentId, userId });
    return teams.find((team) => team.id === data) || null;
  } catch (error) {
    throw mapTournamentTeamMutationError(error);
  }
};

export const deleteTournamentTeam = async ({
  tournamentId,
  teamId,
  userId,
}) => {
  await assertTournamentTeamRosterEditable({ tournamentId, userId });

  const { error } = await supabase
    .from('tournament_teams')
    .delete()
    .eq('id', teamId)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId);

  if (error) throw error;
};

const buildParticipantProfileRegistryQuery = ({
  userId,
  searchTerm = '',
}) => {
  const normalizedSearchTerm = String(searchTerm || '').trim();

  let query = supabase
    .from('participant_profiles')
    .select(participantProfileSelectFields)
    .eq('user_id', userId);

  if (normalizedSearchTerm) {
    const sanitizedSearchTerm = sanitizeParticipantProfileSearchValue(normalizedSearchTerm);
    const normalizedPhoneSearch = normalizeParticipantPhone(normalizedSearchTerm);
    const orClauses = [
      `ign.ilike.%${sanitizedSearchTerm}%`,
      `full_name.ilike.%${sanitizedSearchTerm}%`,
      `phone_number.ilike.%${sanitizedSearchTerm}%`,
    ];

    if (normalizedPhoneSearch) {
      orClauses.push(`phone_number_normalized.ilike.%${normalizedPhoneSearch}%`);
    }

    query = query.or(orClauses.join(','));
  }

  return query;
};

export const fetchTournamentParticipantProfiles = async ({
  userId,
  searchTerm = '',
  limit = 6,
}) => {
  const safeLimit = Number.isFinite(Number(limit))
    ? Math.max(Math.min(Number(limit), 12), 1)
    : 6;
  const normalizedSearchTerm = String(searchTerm || '').trim();

  let query = buildParticipantProfileRegistryQuery({
    userId,
    searchTerm: normalizedSearchTerm,
  });

  if (normalizedSearchTerm) {
    query = query
      .order('last_joined_at', { ascending: false, nullsFirst: false })
      .order('ign', { ascending: true });
  } else {
    query = query
      .order('last_joined_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });
  }

  const { data, error } = await query.limit(safeLimit);
  if (error) throw error;

  const rows = Array.isArray(data) ? data : [];
  if (rows.length === 0) return [];

  const overviewMap = await buildParticipantProfileOverviewMap({
    userId,
    profileRows: rows,
  });

  return rows.map((row) => ({
    ...row,
    ...(overviewMap.get(row.id) || {
      joined_tournaments: 0,
      champion_count: 0,
      latest_result_label: null,
      latest_tournament_name: null,
      match_win_count: 0,
      match_loss_count: 0,
      level: 1,
      xp: 0,
      current_champion_streak: 0,
      best_champion_streak: 0,
      player_title: 'New Challenger',
      player_title_description: 'Still building early tournament history and first key milestones.',
      player_title_tone: 'general',
    }),
  }));
};

export const fetchTournamentPlayerRegistry = async ({
  userId,
  searchTerm = '',
}) => {
  const { data, error } = await buildParticipantProfileRegistryQuery({
    userId,
    searchTerm,
  })
    .order('last_joined_at', { ascending: false, nullsFirst: false })
    .order('ign', { ascending: true })
    .limit(500);

  if (error) throw error;

  const rows = Array.isArray(data) ? data : [];
  if (rows.length === 0) return [];

  const overviewMap = await buildParticipantProfileOverviewMap({
    userId,
    profileRows: rows,
  });

  return rows.map((row) => ({
    ...row,
    ...(overviewMap.get(row.id) || {
      joined_tournaments: 0,
      champion_count: 0,
      latest_result_label: null,
      latest_tournament_name: null,
      match_win_count: 0,
      match_loss_count: 0,
      level: 1,
      xp: 0,
      current_champion_streak: 0,
      best_champion_streak: 0,
      player_title: 'New Challenger',
      player_title_description: 'Still building early tournament history and first key milestones.',
      player_title_tone: 'general',
    }),
  }));
};

const compareTournamentLeaderboardRows = (left, right) => {
  const levelDiff = Number(right?.level || 1) - Number(left?.level || 1);
  if (levelDiff !== 0) return levelDiff;

  const xpDiff = Number(right?.xp || 0) - Number(left?.xp || 0);
  if (xpDiff !== 0) return xpDiff;

  const championDiff = Number(right?.champion_count || 0) - Number(left?.champion_count || 0);
  if (championDiff !== 0) return championDiff;

  const winDiff = Number(right?.match_win_count || 0) - Number(left?.match_win_count || 0);
  if (winDiff !== 0) return winDiff;

  const joinedDiff = Number(right?.joined_tournaments || 0) - Number(left?.joined_tournaments || 0);
  if (joinedDiff !== 0) return joinedDiff;

  return String(left?.ign || '').localeCompare(String(right?.ign || ''));
};

export const fetchTournamentPlayerLeaderboard = async ({
  userId,
  searchTerm = '',
  filters = {},
}) => {
  const normalizedDateFilter = normalizeTournamentPlayerDateFilter(filters?.dateFilter);
  const { data, error } = await buildParticipantProfileRegistryQuery({
    userId,
    searchTerm,
  })
    .order('last_joined_at', { ascending: false, nullsFirst: false })
    .order('ign', { ascending: true })
    .limit(500);

  if (error) throw error;

  const rows = Array.isArray(data) ? data : [];
  if (rows.length === 0) return [];

  const overviewMap = await buildParticipantProfileOverviewMap({
    userId,
    profileRows: rows,
    dateFilter: normalizedDateFilter,
  });

  const players = rows.map((row) => ({
    ...row,
    ...(overviewMap.get(row.id) || {
      joined_tournaments: 0,
      champion_count: 0,
      latest_result_label: null,
      latest_tournament_name: null,
      last_joined_at: null,
      match_win_count: 0,
      match_loss_count: 0,
      level: 1,
      xp: 0,
      current_champion_streak: 0,
      best_champion_streak: 0,
      player_title: 'New Challenger',
      player_title_description: 'Still building early tournament history and first key milestones.',
      player_title_tone: 'general',
    }),
  }));
  const recentlyActiveCutoff = new Date();
  recentlyActiveCutoff.setDate(recentlyActiveCutoff.getDate() - 30);

  return [...players]
    .filter((player) => {
      if (filters?.championsOnly && Number(player?.champion_count || 0) <= 0) return false;
      if (filters?.highLevelOnly && Number(player?.level || 1) < 5) return false;
      if (filters?.recentlyActiveOnly) {
        const lastJoinedAt = player?.last_joined_at ? new Date(player.last_joined_at) : null;
        if (!lastJoinedAt || Number.isNaN(lastJoinedAt.getTime()) || lastJoinedAt < recentlyActiveCutoff) {
          return false;
        }
      }
      return true;
    })
    .sort(compareTournamentLeaderboardRows);
};

export const fetchTournamentParticipantProfileHistory = async ({
  userId,
  profileId,
  dateFilter = 'all',
}) => {
  if (!userId || !profileId) return [];

  const historyMap = await buildTournamentParticipantProfileHistoryMap({
    userId,
    profileIds: [profileId],
  });

  return filterTournamentPlayerHistoryByDateFilter({
    history: historyMap.get(profileId) || [],
    dateFilter,
  });
};

const enrichTournamentParticipantBadgeRows = async ({
  userId,
  badges = [],
}) => {
  const badgeRows = Array.isArray(badges) ? badges : [];
  if (!userId || badgeRows.length === 0) return [];

  const tournamentIds = Array.from(new Set(badgeRows.map((badge) => badge?.source_tournament_id).filter(Boolean)));
  const runIds = Array.from(new Set(badgeRows.map((badge) => badge?.source_run_id).filter(Boolean)));

  const [
    { data: tournaments, error: tournamentsError },
    { data: runs, error: runsError },
  ] = await Promise.all([
    tournamentIds.length > 0
      ? supabase
        .from('tournaments')
        .select('id, name, public_code, status, bracket_type')
        .eq('user_id', userId)
        .in('id', tournamentIds)
      : Promise.resolve({ data: [], error: null }),
    runIds.length > 0
      ? supabase
        .from('tournament_bracket_runs')
        .select('id, tournament_id, status, completed_at, champion_name')
        .eq('user_id', userId)
        .in('id', runIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (tournamentsError) throw tournamentsError;
  if (runsError) throw runsError;

  const tournamentMap = new Map((Array.isArray(tournaments) ? tournaments : []).map((row) => [row.id, row]));
  const runMap = new Map((Array.isArray(runs) ? runs : []).map((row) => [row.id, row]));

  return badgeRows.map((badge) => {
    const runRow = badge?.source_run_id ? runMap.get(badge.source_run_id) : null;
    const tournamentId = badge?.source_tournament_id || runRow?.tournament_id || null;
    const tournamentRow = tournamentId ? tournamentMap.get(tournamentId) : null;

    return {
      ...badge,
      source_tournament_name: tournamentRow?.name || null,
      source_tournament_public_code: tournamentRow?.public_code || null,
      source_tournament_status: tournamentRow?.status || null,
      source_tournament_bracket_type: tournamentRow?.bracket_type || null,
      source_run_status: runRow?.status || null,
      source_run_completed_at: runRow?.completed_at || null,
      source_run_champion_name: runRow?.champion_name || null,
    };
  });
};

export const fetchTournamentParticipantGamifyState = async ({
  userId,
  profileId,
}) => {
  if (!userId || !profileId) {
    return {
      stats: null,
      badges: [],
    };
  }

  const [
    { data: stats, error: statsError },
    { data: badges, error: badgesError },
  ] = await Promise.all([
    supabase
      .from('participant_profile_stats')
      .select(participantProfileStatsSelectFields)
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .maybeSingle(),
    supabase
      .from('participant_profile_badges')
      .select(`
        id,
        profile_id,
        user_id,
        badge_key,
        badge_label,
        unlocked_at,
        source_tournament_id,
        source_run_id,
        metadata_json,
        created_at
      `)
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .order('unlocked_at', { ascending: true }),
  ]);

  if (statsError) throw statsError;
  if (badgesError) throw badgesError;

  const enrichedBadges = await enrichTournamentParticipantBadgeRows({
    userId,
    badges,
  });

  return {
    stats: stats || null,
    badges: enrichedBadges,
  };
};

export const syncTournamentParticipantGamifyState = async ({
  userId,
  profileIds,
  sourceTournamentId = null,
  sourceRunId = null,
}) => syncParticipantProfileGamifyState({
  userId,
  profileIds,
  sourceTournamentId,
  sourceRunId,
});

export const createTournamentParticipantProfile = async ({
  userId,
  values,
}) => {
  const ign = assertValidParticipantIgn(values?.ign || '');
  const existingProfile = await fetchParticipantProfileByIgn({ userId, ign });
  if (existingProfile?.id) {
    throw new Error('IGN ini sudah wujud dalam registry pemain.');
  }

  const payload = {
    user_id: userId,
    ign,
    ign_normalized: normalizeParticipantIgn(ign),
    full_name: sanitizeParticipantFullName(values?.full_name) || null,
    phone_number: String(values?.phone_number || '').trim() || null,
  };

  const { data, error } = await supabase
    .from('participant_profiles')
    .insert(payload)
    .select(participantProfileSelectFields)
    .single();

  if (error) throw error;
  return data;
};

export const updateTournamentParticipantProfile = async ({
  userId,
  profileId,
  values,
}) => {
  if (!userId || !profileId) {
    throw new Error('Rekod pemain tidak sah.');
  }

  const currentProfile = await fetchParticipantProfileById({ profileId, userId });
  if (!currentProfile?.id) {
    throw new Error('Rekod pemain tidak ditemui.');
  }

  const nextIgn = values?.ign !== undefined
    ? assertValidParticipantIgn(values.ign)
    : currentProfile.ign;

  if (normalizeParticipantIgn(nextIgn) !== normalizeParticipantIgn(currentProfile.ign)) {
    const existingProfile = await fetchParticipantProfileByIgn({ userId, ign: nextIgn });
    if (existingProfile?.id && existingProfile.id !== currentProfile.id) {
      throw new Error('IGN ini sudah wujud dalam registry pemain.');
    }
  }

  const payload = {
    ign: nextIgn,
    ign_normalized: normalizeParticipantIgn(nextIgn),
    full_name: values?.full_name !== undefined
      ? sanitizeParticipantFullName(values.full_name) || null
      : currentProfile.full_name,
    phone_number: values?.phone_number !== undefined
      ? String(values.phone_number || '').trim() || null
      : currentProfile.phone_number,
  };

  const { data, error } = await supabase
    .from('participant_profiles')
    .update(payload)
    .eq('id', profileId)
    .eq('user_id', userId)
    .select(participantProfileSelectFields)
    .single();

  if (error) throw error;
  return data;
};

export const mergeTournamentParticipantProfiles = async ({
  userId,
  sourceProfileId,
  targetProfileId,
}) => {
  if (!userId || !sourceProfileId || !targetProfileId) {
    throw new Error('Rekod merge pemain tidak sah.');
  }

  if (sourceProfileId === targetProfileId) {
    throw new Error('Pilih rekod sasaran yang berbeza.');
  }

  const { data, error } = await supabase
    .rpc('merge_tournament_participant_profiles', {
      p_source_profile_id: sourceProfileId,
      p_target_profile_id: targetProfileId,
    });

  if (error) throw error;

  const mergeResult = Array.isArray(data) ? data[0] : data;
  if (!mergeResult?.target_profile_id) {
    throw new Error('Gagal menggabungkan rekod pemain.');
  }

  try {
    await syncParticipantProfileGamifyState({
      userId,
      profileIds: [mergeResult.target_profile_id],
    });
  } catch (syncError) {
    logParticipantGamifySyncWarning({
      userId,
      profileIds: [mergeResult.target_profile_id],
      source: 'merge_tournament_participant_profiles',
      error: syncError,
    });
  }

  return mergeResult;
};

export const fetchTournamentParticipants = async ({ tournamentId, userId }) => {
  const { data, error } = await supabase
    .from('tournament_participants')
    .select(tournamentParticipantSelectFields)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchLatestTournamentTeamBracketSnapshot = async ({ tournamentId, userId }) => {
  const { data, error } = await supabase
    .from('tournament_team_bracket_snapshots')
    .select(tournamentTeamBracketSnapshotSelectFields)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .in('snapshot_status', ['prepared', 'draft'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data || null;
};

export const fetchLatestTournamentTeamBracketRun = async ({ tournamentId, userId }) => {
  const { data, error } = await supabase
    .from('tournament_team_bracket_runs')
    .select(tournamentTeamBracketRunSelectFields)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .in('status', ['prepared', 'draft', 'completed'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data || null;
};

export const fetchTournamentTeamBracketRunsHistory = async ({ tournamentId, userId }) => {
  const { data, error } = await supabase
    .from('tournament_team_bracket_runs')
    .select(tournamentTeamBracketRunSelectFields)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchTournamentTeamBracketMatches = async ({ runId, userId }) => {
  const { data, error } = await supabase
    .from('tournament_team_bracket_matches')
    .select(tournamentTeamBracketMatchSelectFields)
    .eq('run_id', runId)
    .eq('user_id', userId)
    .order('round_index', { ascending: true })
    .order('match_index', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchLatestTournamentBracketSnapshot = async ({ tournamentId, userId }) => {
  const { data, error } = await supabase
    .from('tournament_bracket_snapshots')
    .select(`
      id,
      tournament_id,
      user_id,
      bracket_type,
      snapshot_status,
      participant_count,
      seeded_count,
      snapshot_json,
      created_at,
      updated_at
    `)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .in('snapshot_status', ['prepared', 'draft'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data || null;
};

export const fetchLatestTournamentBracketRun = async ({ tournamentId, userId }) => {
  const { data, error } = await supabase
    .from('tournament_bracket_runs')
    .select(`
      id,
      tournament_id,
      user_id,
      snapshot_id,
      bracket_type,
      status,
      total_rounds,
      participant_count,
      champion_name,
      champion_seed_number,
      champion_snapshot_ref,
      final_match_id,
      completed_at,
      created_at,
      updated_at
    `)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .in('status', ['prepared', 'draft', 'completed'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data || null;
};

export const fetchTournamentBracketRunsHistory = async ({ tournamentId, userId }) => {
  const { data, error } = await supabase
    .from('tournament_bracket_runs')
    .select(`
      id,
      tournament_id,
      user_id,
      snapshot_id,
      bracket_type,
      status,
      total_rounds,
      participant_count,
      champion_name,
      champion_seed_number,
      champion_snapshot_ref,
      final_match_id,
      completed_at,
      created_at,
      updated_at
    `)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchTournamentRunAuditEvents = async ({
  tournamentId,
  userId,
  limit = 30,
}) => {
  const safeLimit = Number.isFinite(Number(limit)) ? Math.max(Math.min(Number(limit), 100), 1) : 30;

  const { data, error } = await supabase
    .from('tournament_run_audit_events')
    .select(`
      id,
      tournament_id,
      user_id,
      run_id,
      snapshot_id,
      event_type,
      event_note,
      metadata_json,
      created_at
    `)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(safeLimit);

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const fetchBracketRunMatches = async ({ runId, userId }) => {
  const { data, error } = await supabase
    .from('tournament_bracket_matches')
    .select(`
      id,
      run_id,
      tournament_id,
      user_id,
      round_index,
      match_index,
      bracket_side,
      source_snapshot_id,
      seed_a,
      seed_b,
      participant_a_name,
      participant_b_name,
      participant_a_snapshot_ref,
      participant_b_snapshot_ref,
      match_status,
      score_a,
      score_b,
      winner_participant_name,
      winner_seed_number,
      winner_source_slot,
      winner_snapshot_ref,
      completed_at,
      winner_slot_target_id,
      loser_slot_target_id,
      created_at,
      updated_at
    `)
    .eq('run_id', runId)
    .eq('user_id', userId)
    .order('round_index', { ascending: true })
    .order('match_index', { ascending: true });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

const ensureTournamentStages = async ({
  tournament,
  userId,
}) => {
  if (!tournament?.id || !userId) return [];

  const existingStages = await fetchTournamentStages({
    tournamentId: tournament.id,
    userId,
  });

  if (existingStages.length > 0) {
    return existingStages;
  }

  const flowMode = normalizeTournamentStageFlow(
    tournament?.settings_json?.stage_flow,
    TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION
  );

  const stageBlueprints = buildTournamentStageBlueprints({
    tournament,
    flowMode,
  });

  if (stageBlueprints.length === 0) return [];

  const payload = stageBlueprints.map((stage) => ({
    tournament_id: tournament.id,
    user_id: userId,
    stage_order: stage.stage_order,
    stage_type: stage.stage_type,
    name: stage.name,
    status: stage.status,
    settings_json: stage.settings_json || {},
  }));

  const { data, error } = await supabase
    .from('tournament_stages')
    .insert(payload)
    .select(tournamentStageSelectFields);

  if (error) throw error;

  return Array.isArray(data)
    ? [...data].sort((left, right) => Number(left?.stage_order || 0) - Number(right?.stage_order || 0))
    : [];
};

export const createTournament = async ({
  userId,
  template,
  baseValues,
  dynamicSettings,
  recommendationMeta,
}) => {
  const tournamentName = String(baseValues?.name || '').trim();
  const eventDate = baseValues?.event_date ? new Date(baseValues.event_date) : null;
  if (!tournamentName) throw new Error('Nama tournament wajib diisi.');
  if (!eventDate || Number.isNaN(eventDate.getTime())) throw new Error('Tarikh event tidak sah.');

  const maxPlayers = Number.parseInt(baseValues?.max_players, 10);
  const roundTimeMinutes = Number.parseInt(baseValues?.round_time_minutes, 10);
  const entryFee = Number.parseFloat(baseValues?.entry_fee || 0);
  const competitionMode = normalizeTournamentCompetitionMode(
    baseValues?.competition_mode,
    TOURNAMENT_COMPETITION_MODE.INDIVIDUAL
  );
  const stageFlow = normalizeTournamentStageFlow(
    baseValues?.stage_flow,
    TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION
  );
  const groupStageSettings = normalizeTournamentGroupStageSettings(
    {
      group_stage: {
        pool_count: baseValues?.group_pool_count,
        qualifiers_per_group: baseValues?.qualifiers_per_group,
        match_format: baseValues?.group_match_format,
        round_time_minutes: baseValues?.group_round_time_minutes,
      },
    },
    {
      max_players: Number.isFinite(maxPlayers) ? Math.max(maxPlayers, 2) : 8,
      round_time_minutes: Number.isFinite(roundTimeMinutes) ? Math.max(roundTimeMinutes, 1) : 20,
    }
  );
  const normalizedBracketType = competitionMode === TOURNAMENT_COMPETITION_MODE.TEAM
    ? 'single_elimination'
    : stageFlow === TOURNAMENT_STAGE_FLOW.GROUP_TO_SINGLE_ELIMINATION
    ? 'single_elimination'
    : String(baseValues?.bracket_type || '').trim();

  const payload = {
    user_id: userId,
    template_id: template?.id || null,
    name: tournamentName,
    slug: toTournamentSlug(tournamentName),
    category: String(baseValues?.category || template?.category || 'General').trim() || 'General',
    competition_mode: competitionMode,
    bracket_type: normalizedBracketType,
    status: 'draft',
    event_date: eventDate.toISOString(),
    venue: String(baseValues?.venue || '').trim(),
    entry_fee: Number.isFinite(entryFee) ? Math.max(entryFee, 0) : 0,
    max_players: Number.isFinite(maxPlayers) ? Math.max(maxPlayers, 2) : 8,
    match_format: normalizeMatchFormat(baseValues?.match_format),
    round_time_minutes: Number.isFinite(roundTimeMinutes) ? Math.max(roundTimeMinutes, 1) : 20,
    notes: String(baseValues?.notes || '').trim() || null,
    settings_json: {
      stage_flow: stageFlow,
      stages_version: 1,
      template_slug: template?.slug || 'custom',
      template_name: template?.name || 'Custom',
      competition_mode: competitionMode,
      dynamic_settings: dynamicSettings || {},
      bracket_recommendation: recommendationMeta || null,
      recommended_participant_sizes: baseValues?.recommended_participant_sizes || [],
      team_mode: competitionMode === TOURNAMENT_COMPETITION_MODE.TEAM
        ? {
          roster_size: TOURNAMENT_TEAM_ROSTER_SIZE,
          substitutions_allowed: false,
          mode: 'team_fight',
          foundation_status: 'group_and_knockout_ready',
        }
        : null,
      group_stage: stageFlow === TOURNAMENT_STAGE_FLOW.GROUP_TO_SINGLE_ELIMINATION
        ? {
          ...groupStageSettings,
        }
        : null,
    },
  };

  const { data, error } = await supabase
    .from('tournaments')
    .insert(payload)
    .select(`
      id,
      user_id,
      template_id,
      name,
      slug,
      public_code,
      short_code,
      category,
      competition_mode,
      bracket_type,
      status,
      event_date,
      venue,
      entry_fee,
      max_players,
      match_format,
      round_time_minutes,
      settings_json,
      notes,
      created_at,
      updated_at
    `)
    .single();

  if (error) throw error;

  await ensureTournamentStages({
    tournament: data,
    userId,
  });

  return data;
};

export const bootstrapTournamentGroupPools = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const stage = await fetchTournamentStageById({ stageId, userId });
  if (!stage?.id) {
    throw new Error('Stage group tidak ditemui.');
  }

  const tournament = await fetchTournamentById({ tournamentId, userId });
  if (!tournament?.id) {
    throw new Error('Tournament tidak ditemui.');
  }

  const settings = normalizeTournamentGroupStageSettings(tournament?.settings_json, tournament);
  const existingPools = await fetchTournamentGroupPools({ stageId, userId });

  if (existingPools.length > 0) {
    return existingPools;
  }

  const payload = buildTournamentGroupPoolBlueprints(settings.pool_count).map((pool) => ({
    stage_id: stageId,
    user_id: userId,
    pool_name: pool.pool_name,
    pool_order: pool.pool_order,
    settings_json: {
      flow_mode: tournament?.settings_json?.stage_flow || TOURNAMENT_STAGE_FLOW.GROUP_TO_SINGLE_ELIMINATION,
    },
  }));

  const { data, error } = await supabase
    .from('tournament_group_pools')
    .insert(payload)
    .select(tournamentGroupPoolSelectFields);

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const clearTournamentGroupAssignments = async ({
  stageId,
  userId,
}) => {
  const existingMatches = await fetchTournamentGroupMatches({ stageId, userId });
  const hasCompletedMatches = existingMatches.some((match) => match?.match_status === GROUP_STAGE_MATCH_STATUS.COMPLETED);
  if (hasCompletedMatches) {
    throw new Error('Tidak boleh reset group assignment selepas ada perlawanan group yang sudah selesai.');
  }

  const { error } = await supabase
    .from('tournament_group_pool_members')
    .delete()
    .eq('stage_id', stageId)
    .eq('user_id', userId);

  if (error) throw error;

  await clearTournamentGroupQualificationReview({
    stageId,
    userId,
  });

  return { success: true };
};

const sortGroupPoolMembersForManualEdit = (left, right) => {
  const leftSeed = Number.isFinite(Number(left?.seed_number)) ? Number(left.seed_number) : Number.MAX_SAFE_INTEGER;
  const rightSeed = Number.isFinite(Number(right?.seed_number)) ? Number(right.seed_number) : Number.MAX_SAFE_INTEGER;
  if (leftSeed !== rightSeed) return leftSeed - rightSeed;
  return new Date(left?.created_at || 0).getTime() - new Date(right?.created_at || 0).getTime();
};

const reseedGroupPoolMembers = (members = []) => (
  [...(Array.isArray(members) ? members : [])]
    .sort(sortGroupPoolMembersForManualEdit)
    .map((member, index) => ({
      ...member,
      seed_number: index + 1,
    }))
);

const syncGroupPoolMemberSeeds = async ({
  members = [],
  userId,
}) => {
  const reseeded = reseedGroupPoolMembers(members);

  await Promise.all(reseeded.map(async (member) => {
    const { error } = await supabase
      .from('tournament_group_pool_members')
      .update({ seed_number: member.seed_number })
      .eq('id', member.id)
      .eq('user_id', userId);

    if (error) throw error;
  }));

  return reseeded;
};

const resetGeneratedGroupMatchesIfEditable = async ({
  stageId,
  userId,
}) => {
  const existingMatches = await fetchTournamentGroupMatches({ stageId, userId });
  const hasCompletedMatches = existingMatches.some((match) => match?.match_status === GROUP_STAGE_MATCH_STATUS.COMPLETED);

  if (hasCompletedMatches) {
    throw new Error('Tidak boleh ubah group assignment selepas ada result group match.');
  }

  const resetCount = existingMatches.length;
  if (resetCount > 0) {
    const { error } = await supabase
      .from('tournament_group_matches')
      .delete()
      .eq('stage_id', stageId)
      .eq('user_id', userId);

    if (error) throw error;
  }

  await updateTournamentStageStatus({
    stageId,
    userId,
    status: TOURNAMENT_STAGE_STATUS.READY,
  });

  return { resetCount };
};

export const autoAssignTournamentGroupPools = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const [pools, participants, existingMatches] = await Promise.all([
    fetchTournamentGroupPools({ stageId, userId }),
    fetchTournamentParticipants({ tournamentId, userId }),
    fetchTournamentGroupMatches({ stageId, userId }),
  ]);

  if (pools.length < 2) {
    throw new Error('Sediakan group pools dahulu sebelum auto assign peserta.');
  }

  const hasCompletedMatches = existingMatches.some((match) => match?.match_status === GROUP_STAGE_MATCH_STATUS.COMPLETED);
  if (hasCompletedMatches) {
    throw new Error('Tidak boleh ubah group assignment selepas ada result group match.');
  }

  const assignments = autoAssignParticipantsToPools({
    participants,
    pools,
  });

  const deleteResult = await supabase
    .from('tournament_group_pool_members')
    .delete()
    .eq('stage_id', stageId)
    .eq('user_id', userId);

  if (deleteResult.error) throw deleteResult.error;

  if (assignments.length === 0) {
    return [];
  }

  const payload = assignments.map((assignment) => ({
    stage_id: stageId,
    pool_id: assignment.pool_id,
    user_id: userId,
    participant_id: assignment.participant_id,
    seed_number: assignment.seed_number,
  }));

  const { data, error } = await supabase
    .from('tournament_group_pool_members')
    .insert(payload)
    .select(tournamentGroupPoolMemberSelectFields);

  if (error) throw error;
  await clearTournamentGroupQualificationReview({
    stageId,
    userId,
  });
  return Array.isArray(data) ? data : [];
};

export const moveTournamentGroupPoolMember = async ({
  stageId,
  userId,
  memberId,
  targetPoolId,
}) => {
  if (!stageId || !userId || !memberId || !targetPoolId) {
    throw new Error('Maklumat move player tidak lengkap.');
  }

  const [{ resetCount }, pools, poolMembers] = await Promise.all([
    resetGeneratedGroupMatchesIfEditable({ stageId, userId }),
    fetchTournamentGroupPools({ stageId, userId }),
    fetchTournamentGroupPoolMembers({ stageId, userId }),
  ]);

  const targetPool = pools.find((pool) => pool.id === targetPoolId);
  if (!targetPool?.id) {
    throw new Error('Pool sasaran tidak ditemui.');
  }

  const member = poolMembers.find((row) => row.id === memberId);
  if (!member?.id) {
    throw new Error('Ahli group tidak ditemui.');
  }

  if (member.pool_id === targetPoolId) {
    throw new Error('Pemain sudah berada dalam pool ini.');
  }

  const sourcePoolMembers = poolMembers.filter((row) => row.pool_id === member.pool_id && row.id !== memberId);
  const targetPoolMembers = poolMembers.filter((row) => row.pool_id === targetPoolId);

  const { data: updatedMember, error: updateError } = await supabase
    .from('tournament_group_pool_members')
    .update({ pool_id: targetPoolId })
    .eq('id', memberId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .select(tournamentGroupPoolMemberSelectFields)
    .single();

  if (updateError) throw updateError;

  await syncGroupPoolMemberSeeds({
    members: sourcePoolMembers,
    userId,
  });
  await syncGroupPoolMemberSeeds({
    members: [...targetPoolMembers, updatedMember],
    userId,
  });
  await clearTournamentGroupQualificationReview({
    stageId,
    userId,
  });

  return {
    success: true,
    resetCount,
  };
};

export const reorderTournamentGroupPoolMember = async ({
  stageId,
  userId,
  memberId,
  direction,
}) => {
  const normalizedDirection = String(direction || '').trim().toLowerCase();
  if (!stageId || !userId || !memberId || !['up', 'down'].includes(normalizedDirection)) {
    throw new Error('Maklumat reseed group tidak lengkap.');
  }

  const [{ resetCount }, poolMembers] = await Promise.all([
    resetGeneratedGroupMatchesIfEditable({ stageId, userId }),
    fetchTournamentGroupPoolMembers({ stageId, userId }),
  ]);

  const currentMember = poolMembers.find((row) => row.id === memberId);
  if (!currentMember?.id) {
    throw new Error('Ahli group tidak ditemui.');
  }

  const membersInPool = [...poolMembers]
    .filter((row) => row.pool_id === currentMember.pool_id)
    .sort(sortGroupPoolMembersForManualEdit);

  const currentIndex = membersInPool.findIndex((row) => row.id === memberId);
  if (currentIndex < 0) {
    throw new Error('Kedudukan pemain dalam pool tidak sah.');
  }

  const targetIndex = normalizedDirection === 'up'
    ? currentIndex - 1
    : currentIndex + 1;

  if (targetIndex < 0 || targetIndex >= membersInPool.length) {
    return { success: true, resetCount };
  }

  const reordered = [...membersInPool];
  const [selected] = reordered.splice(currentIndex, 1);
  reordered.splice(targetIndex, 0, selected);

  await Promise.all(reordered.map(async (member, index) => {
    const { error } = await supabase
      .from('tournament_group_pool_members')
      .update({ seed_number: index + 1 })
      .eq('id', member.id)
      .eq('stage_id', stageId)
      .eq('user_id', userId);

    if (error) throw error;
  }));
  await clearTournamentGroupQualificationReview({
    stageId,
    userId,
  });

  return {
    success: true,
    resetCount,
  };
};

export const reorderTournamentGroupStandingOverride = async ({
  tournamentId,
  stageId,
  poolId,
  userId,
  participantId,
  direction,
}) => {
  const normalizedDirection = String(direction || '').trim().toLowerCase();
  if (!tournamentId || !stageId || !poolId || !userId || !participantId || !['up', 'down'].includes(normalizedDirection)) {
    throw new Error('Maklumat tiebreak override tidak lengkap.');
  }

  const summary = await fetchTournamentGroupStageSummary({
    tournamentId,
    stageId,
    userId,
  });

  const poolStanding = (summary?.standings || []).find((entry) => entry.pool?.id === poolId);
  if (!poolStanding?.pool?.id) {
    throw new Error('Pool standing tidak ditemui.');
  }

  if ((poolStanding.matches || []).filter((match) => String(match?.match_status || '').trim().toLowerCase() === GROUP_STAGE_MATCH_STATUS.COMPLETED).length === 0) {
    throw new Error('Manual tiebreak override hanya relevan selepas ada result group match.');
  }

  const currentOrder = (poolStanding.rows || []).map((row) => String(row.participant_id));
  const currentIndex = currentOrder.indexOf(String(participantId));
  if (currentIndex < 0) {
    throw new Error('Peserta tidak ditemui dalam standing pool ini.');
  }

  const targetIndex = normalizedDirection === 'up'
    ? currentIndex - 1
    : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= currentOrder.length) {
    return { success: true };
  }

  const reordered = [...currentOrder];
  const [selected] = reordered.splice(currentIndex, 1);
  reordered.splice(targetIndex, 0, selected);

  await patchTournamentGroupPoolSettings({
    poolId,
    stageId,
    userId,
    mutate: (currentSettings) => ({
      ...(currentSettings || {}),
      [getGroupStandingOverrideKey()]: reordered,
    }),
  });

  await clearTournamentGroupQualificationReview({
    stageId,
    userId,
  });

  return { success: true };
};

export const clearTournamentGroupStandingOverride = async ({
  stageId,
  poolId,
  userId,
}) => {
  if (!stageId || !poolId || !userId) {
    throw new Error('Maklumat clear tiebreak override tidak lengkap.');
  }

  await patchTournamentGroupPoolSettings({
    poolId,
    stageId,
    userId,
    mutate: (currentSettings) => {
      const nextSettings = { ...(currentSettings || {}) };
      delete nextSettings[getGroupStandingOverrideKey()];
      return nextSettings;
    },
  });

  await clearTournamentGroupQualificationReview({
    stageId,
    userId,
  });

  return { success: true };
};

export const confirmTournamentGroupQualificationReview = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const summary = await fetchTournamentGroupStageSummary({
    tournamentId,
    stageId,
    userId,
  });

  if (!summary?.readiness?.canGenerateKnockout) {
    throw new Error(summary?.readiness?.message || 'Group stage belum sedia untuk review qualifier.');
  }

  const qualificationSignature = buildGroupQualificationSignature(summary.qualifiers || []);

  const updatedStage = await patchTournamentStageSettings({
    stageId,
    userId,
    mutate: (currentSettings) => ({
      ...(currentSettings || {}),
      qualification_review: {
        confirmed_at: new Date().toISOString(),
        qualification_signature: qualificationSignature,
        qualifier_count: (summary.qualifiers || []).length,
        qualifier_ids: (summary.qualifiers || []).map((qualifier) => qualifier.participant_id),
      },
    }),
  });

  return updatedStage;
};

export const resetTournamentGroupQualificationReview = async ({
  stageId,
  userId,
}) => clearTournamentGroupQualificationReview({
  stageId,
  userId,
});

export const generateTournamentGroupMatches = async ({
  stageId,
  userId,
}) => {
  const [pools, poolMembers, existingMatches] = await Promise.all([
    fetchTournamentGroupPools({ stageId, userId }),
    fetchTournamentGroupPoolMembers({ stageId, userId }),
    fetchTournamentGroupMatches({ stageId, userId }),
  ]);

  if (pools.length < 2) {
    throw new Error('Sediakan group pools dahulu sebelum jana round robin matches.');
  }

  if (poolMembers.length < 2) {
    throw new Error('Assign peserta ke group dahulu sebelum jana round robin matches.');
  }

  const hasCompletedMatches = existingMatches.some((match) => match?.match_status === GROUP_STAGE_MATCH_STATUS.COMPLETED);
  if (hasCompletedMatches) {
    throw new Error('Tidak boleh jana semula group matches selepas ada result yang telah selesai.');
  }

  const generatedMatches = generateRoundRobinMatchesForPools({
    pools,
    poolMembers,
  });

  const deleteResult = await supabase
    .from('tournament_group_matches')
    .delete()
    .eq('stage_id', stageId)
    .eq('user_id', userId);

  if (deleteResult.error) throw deleteResult.error;

  if (generatedMatches.length === 0) {
    return [];
  }

  const payload = generatedMatches.map((match) => ({
    stage_id: stageId,
    pool_id: match.pool_id,
    user_id: userId,
    round_index: match.round_index,
    match_index: match.match_index,
    participant_a_id: match.participant_a_id,
    participant_b_id: match.participant_b_id,
    match_status: GROUP_STAGE_MATCH_STATUS.READY,
  }));

  const { data, error } = await supabase
    .from('tournament_group_matches')
    .insert(payload)
    .select(tournamentGroupMatchSelectFields);

  if (error) throw error;
  await clearTournamentGroupQualificationReview({
    stageId,
    userId,
  });
  return Array.isArray(data) ? data : [];
};

export const saveTournamentGroupMatchResult = async ({
  tournamentId,
  stageId,
  matchId,
  userId,
  scoreA,
  scoreB,
}) => {
  const [stageContext, { data: match, error: matchError }] = await Promise.all([
    fetchTournamentStageContext({
      tournamentId,
      stageId,
      userId,
    }),
    supabase
      .from('tournament_group_matches')
      .select(tournamentGroupMatchSelectFields)
      .eq('id', matchId)
      .eq('stage_id', stageId)
      .eq('user_id', userId)
      .single(),
  ]);
  const tournament = stageContext?.tournament;

  if (matchError) throw matchError;

  if (!match?.participant_a_id || !match?.participant_b_id) {
    throw new Error('Group match slot belum lengkap.');
  }

  const settings = normalizeTournamentGroupStageSettings(tournament?.settings_json, tournament);
  const validation = validateMatchScore({
    matchFormat: settings.match_format,
    scoreA,
    scoreB,
  });

  if (!validation.isValid || !validation.normalized) {
    throw new Error(validation.reason || 'Score group match tidak sah.');
  }

  const winnerParticipantId = validation.normalized.winnerSide === 'A'
    ? match.participant_a_id
    : match.participant_b_id;

  const { data, error } = await supabase
    .from('tournament_group_matches')
    .update({
      score_a: validation.normalized.scoreA,
      score_b: validation.normalized.scoreB,
      winner_participant_id: winnerParticipantId,
      match_status: GROUP_STAGE_MATCH_STATUS.COMPLETED,
      completed_at: new Date().toISOString(),
    })
    .eq('id', matchId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .select(tournamentGroupMatchSelectFields)
    .single();

  if (error) throw error;

  const allMatches = await fetchTournamentGroupMatches({ stageId, userId });
  const nextStageStatus = allMatches.length > 0
    && allMatches.every((groupMatch) => String(groupMatch?.match_status || '').trim().toLowerCase() === GROUP_STAGE_MATCH_STATUS.COMPLETED)
    ? TOURNAMENT_STAGE_STATUS.COMPLETED
    : TOURNAMENT_STAGE_STATUS.ONGOING;

  await updateTournamentStageStatus({
    stageId,
    userId,
    status: nextStageStatus,
  });
  await clearTournamentGroupQualificationReview({
    stageId,
    userId,
  });

  return data;
};

export const clearTournamentGroupMatchResult = async ({
  stageId,
  matchId,
  userId,
}) => {
  const { data, error } = await supabase
    .from('tournament_group_matches')
    .update({
      score_a: null,
      score_b: null,
      winner_participant_id: null,
      match_status: GROUP_STAGE_MATCH_STATUS.READY,
      completed_at: null,
    })
    .eq('id', matchId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .select(tournamentGroupMatchSelectFields)
    .single();

  if (error) throw error;

  await updateTournamentStageStatus({
    stageId,
    userId,
    status: TOURNAMENT_STAGE_STATUS.ONGOING,
  });
  await clearTournamentGroupQualificationReview({
    stageId,
    userId,
  });

  return data;
};

export const createKnockoutFromGroupStage = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const groupSummary = await fetchTournamentGroupStageSummary({
    tournamentId,
    stageId,
    userId,
  });

  if (!groupSummary?.stage?.id || groupSummary.stage.stage_type !== TOURNAMENT_STAGE_TYPE.GROUP_STAGE) {
    throw new Error('Stage group tidak sah untuk handoff knockout.');
  }

  if (!groupSummary.readiness.canGenerateKnockout) {
    throw new Error(groupSummary.readiness.message || 'Group stage belum sedia untuk knockout handoff.');
  }

  if (!groupSummary.readiness.reviewConfirmed) {
    throw new Error('Sahkan qualification review dahulu sebelum jana knockout stage.');
  }

  if (groupSummary.readiness.knockoutAlreadyGenerated) {
    throw new Error('Knockout stage sudah dijana. Gunakan tab Bracket untuk teruskan workflow seterusnya.');
  }

  const stages = await fetchTournamentStages({ tournamentId, userId });
  const knockoutStage = stages.find((stage) => stage.stage_type === TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION);
  if (!knockoutStage?.id) {
    throw new Error('Knockout stage tidak ditemui.');
  }

  const existingSnapshot = await fetchLatestTournamentBracketSnapshot({ tournamentId, userId });
  if (existingSnapshot?.id && existingSnapshot.snapshot_status === 'prepared') {
    const { error: archiveError } = await supabase
      .from('tournament_bracket_snapshots')
      .update({ snapshot_status: 'archived' })
      .eq('tournament_id', tournamentId)
      .eq('user_id', userId)
      .eq('snapshot_status', 'prepared');
    if (archiveError) throw archiveError;
  }

  const participantMap = new Map((groupSummary.participants || []).map((participant) => [participant.id, participant]));
  const seededParticipants = groupSummary.qualifiers.map((qualifier) => {
    const participant = participantMap.get(qualifier.participant_id);
    if (!participant?.id) {
      throw new Error(`Participant qualifier ${qualifier.display_name || qualifier.participant_id} tidak ditemui.`);
    }

    return {
      ...participant,
      seed_number: qualifier.qualification_seed,
    };
  });

  const snapshotData = buildBracketInputSnapshot({
    tournament: {
      id: tournamentId,
      name: groupSummary.tournament?.name,
      bracket_type: 'single_elimination',
      status: groupSummary.tournament?.status,
      event_date: groupSummary.tournament?.event_date,
    },
    participants: seededParticipants,
  });

  const { data: createdSnapshot, error: createSnapshotError } = await supabase
    .from('tournament_bracket_snapshots')
    .insert({
      tournament_id: tournamentId,
      user_id: userId,
      bracket_type: 'single_elimination',
      snapshot_status: 'prepared',
      participant_count: Number(snapshotData?.readiness?.active_count || seededParticipants.length),
      seeded_count: Number(snapshotData?.readiness?.seeded_count || seededParticipants.length),
      snapshot_json: {
        ...snapshotData,
        source_stage: {
          id: groupSummary.stage.id,
          type: groupSummary.stage.stage_type,
          qualifiers: groupSummary.qualifiers,
        },
      },
    })
    .select(`
      id,
      tournament_id,
      user_id,
      bracket_type,
      snapshot_status,
      participant_count,
      seeded_count,
      snapshot_json,
      created_at,
      updated_at
    `)
    .single();

  if (createSnapshotError) throw createSnapshotError;

  const createdRun = await createBracketRunFromPreparedSnapshot({
    tournamentId,
    userId,
    snapshot: createdSnapshot,
    auditContext: {
      source: 'group_stage_handoff',
      runCreatedNote: 'Run created from qualified participants after group stage.',
      metadata: {
        source_stage_id: groupSummary.stage.id,
        qualifier_count: groupSummary.qualifiers.length,
      },
    },
  });

  await updateTournamentStageStatus({
    stageId: groupSummary.stage.id,
    userId,
    status: TOURNAMENT_STAGE_STATUS.COMPLETED,
  });

  await updateTournamentStageStatus({
    stageId: knockoutStage.id,
    userId,
    status: TOURNAMENT_STAGE_STATUS.READY,
  });

  return {
    snapshot: createdSnapshot,
    run: createdRun,
    qualifiers: groupSummary.qualifiers,
  };
};

export const bootstrapTournamentTeamGroupPools = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const [stage, tournament] = await Promise.all([
    assertTournamentTeamGroupStageEditable({ stageId, userId }),
    assertTeamGroupStageTournamentContext({ tournamentId, userId }),
  ]);

  if (!stage?.id || stage.stage_type !== TOURNAMENT_STAGE_TYPE.GROUP_STAGE) {
    throw new Error('Stage group team tidak ditemui.');
  }

  const settings = normalizeTournamentTeamGroupStageSettings(tournament?.settings_json, tournament);
  const existingPools = await fetchTournamentTeamGroupPools({ stageId, userId });
  if (existingPools.length > 0) {
    return existingPools;
  }

  const payload = buildTournamentTeamGroupPoolBlueprints(settings.pool_count).map((pool) => ({
    stage_id: stageId,
    user_id: userId,
    pool_name: pool.pool_name,
    pool_order: pool.pool_order,
    settings_json: {
      flow_mode: tournament?.settings_json?.stage_flow || TOURNAMENT_STAGE_FLOW.GROUP_TO_SINGLE_ELIMINATION,
    },
  }));

  const { data, error } = await supabase
    .from('tournament_team_group_pools')
    .insert(payload)
    .select(tournamentTeamGroupPoolSelectFields);

  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export const clearTournamentTeamGroupAssignments = async ({
  stageId,
  userId,
}) => {
  await assertTournamentTeamGroupStageEditable({ stageId, userId });
  const existingMatches = await fetchTournamentTeamGroupMatches({ stageId, userId });
  const hasCompletedMatches = existingMatches.some((match) => match?.match_status === TEAM_GROUP_STAGE_MATCH_STATUS.COMPLETED);
  if (hasCompletedMatches) {
    throw new Error('Tidak boleh reset team group assignment selepas ada perlawanan group yang sudah selesai.');
  }

  const { error } = await supabase
    .from('tournament_team_group_pool_members')
    .delete()
    .eq('stage_id', stageId)
    .eq('user_id', userId);

  if (error) throw error;

  await clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });

  return { success: true };
};

const sortTeamGroupPoolMembersForManualEdit = (left, right) => {
  const leftSeed = Number.isFinite(Number(left?.seed_number)) ? Number(left.seed_number) : Number.MAX_SAFE_INTEGER;
  const rightSeed = Number.isFinite(Number(right?.seed_number)) ? Number(right.seed_number) : Number.MAX_SAFE_INTEGER;
  if (leftSeed !== rightSeed) return leftSeed - rightSeed;
  return new Date(left?.created_at || 0).getTime() - new Date(right?.created_at || 0).getTime();
};

const reseedTeamGroupPoolMembers = (members = []) => (
  [...(Array.isArray(members) ? members : [])]
    .sort(sortTeamGroupPoolMembersForManualEdit)
    .map((member, index) => ({
      ...member,
      seed_number: index + 1,
    }))
);

const syncTeamGroupPoolMemberSeeds = async ({
  members = [],
  userId,
}) => {
  const reseeded = reseedTeamGroupPoolMembers(members);

  await Promise.all(reseeded.map(async (member) => {
    const { error } = await supabase
      .from('tournament_team_group_pool_members')
      .update({ seed_number: member.seed_number })
      .eq('id', member.id)
      .eq('user_id', userId);

    if (error) throw error;
  }));

  return reseeded;
};

const resetGeneratedTeamGroupMatchesIfEditable = async ({
  stageId,
  userId,
}) => {
  await assertTournamentTeamGroupStageEditable({ stageId, userId });
  const existingMatches = await fetchTournamentTeamGroupMatches({ stageId, userId });
  const hasCompletedMatches = existingMatches.some((match) => match?.match_status === TEAM_GROUP_STAGE_MATCH_STATUS.COMPLETED);

  if (hasCompletedMatches) {
    throw new Error('Tidak boleh ubah team group assignment selepas ada result group match.');
  }

  const resetCount = existingMatches.length;
  if (resetCount > 0) {
    const { error } = await supabase
      .from('tournament_team_group_matches')
      .delete()
      .eq('stage_id', stageId)
      .eq('user_id', userId);

    if (error) throw error;
  }

  await updateTournamentStageStatus({
    stageId,
    userId,
    status: TOURNAMENT_STAGE_STATUS.READY,
  });

  return { resetCount };
};

export const autoAssignTournamentTeamGroupPools = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  await assertTournamentTeamGroupStageEditable({ stageId, userId });
  const [pools, teams, existingMatches] = await Promise.all([
    fetchTournamentTeamGroupPools({ stageId, userId }),
    fetchTournamentTeams({ tournamentId, userId }),
    fetchTournamentTeamGroupMatches({ stageId, userId }),
  ]);

  if (pools.length < 2) {
    throw new Error('Sediakan group pools dahulu sebelum auto assign team.');
  }

  const hasCompletedMatches = existingMatches.some((match) => match?.match_status === TEAM_GROUP_STAGE_MATCH_STATUS.COMPLETED);
  if (hasCompletedMatches) {
    throw new Error('Tidak boleh ubah team group assignment selepas ada result group match.');
  }

  const assignments = autoAssignTeamsToPools({
    teams,
    pools,
  });

  const deleteResult = await supabase
    .from('tournament_team_group_pool_members')
    .delete()
    .eq('stage_id', stageId)
    .eq('user_id', userId);

  if (deleteResult.error) throw deleteResult.error;

  if (assignments.length === 0) {
    return [];
  }

  const payload = assignments.map((assignment) => ({
    stage_id: stageId,
    pool_id: assignment.pool_id,
    user_id: userId,
    team_id: assignment.team_id,
    seed_number: assignment.seed_number,
  }));

  const { data, error } = await supabase
    .from('tournament_team_group_pool_members')
    .insert(payload)
    .select(tournamentTeamGroupPoolMemberSelectFields);

  if (error) throw error;
  await clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });
  return Array.isArray(data) ? data : [];
};

export const moveTournamentTeamGroupPoolMember = async ({
  stageId,
  userId,
  memberId,
  targetPoolId,
}) => {
  if (!stageId || !userId || !memberId || !targetPoolId) {
    throw new Error('Maklumat move team tidak lengkap.');
  }

  const [{ resetCount }, pools, poolMembers] = await Promise.all([
    resetGeneratedTeamGroupMatchesIfEditable({ stageId, userId }),
    fetchTournamentTeamGroupPools({ stageId, userId }),
    fetchTournamentTeamGroupPoolMembers({ stageId, userId }),
  ]);

  const targetPool = pools.find((pool) => pool.id === targetPoolId);
  if (!targetPool?.id) {
    throw new Error('Pool sasaran tidak ditemui.');
  }

  const member = poolMembers.find((row) => row.id === memberId);
  if (!member?.id) {
    throw new Error('Ahli team group tidak ditemui.');
  }

  if (member.pool_id === targetPoolId) {
    throw new Error('Team sudah berada dalam pool ini.');
  }

  const sourcePoolMembers = poolMembers.filter((row) => row.pool_id === member.pool_id && row.id !== memberId);
  const targetPoolMembers = poolMembers.filter((row) => row.pool_id === targetPoolId);

  const { data: updatedMember, error: updateError } = await supabase
    .from('tournament_team_group_pool_members')
    .update({ pool_id: targetPoolId })
    .eq('id', memberId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .select(tournamentTeamGroupPoolMemberSelectFields)
    .single();

  if (updateError) throw updateError;

  await syncTeamGroupPoolMemberSeeds({
    members: sourcePoolMembers,
    userId,
  });
  await syncTeamGroupPoolMemberSeeds({
    members: [...targetPoolMembers, updatedMember],
    userId,
  });
  await clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });

  return {
    success: true,
    resetCount,
  };
};

export const reorderTournamentTeamGroupPoolMember = async ({
  stageId,
  userId,
  memberId,
  direction,
}) => {
  const normalizedDirection = String(direction || '').trim().toLowerCase();
  if (!stageId || !userId || !memberId || !['up', 'down'].includes(normalizedDirection)) {
    throw new Error('Maklumat reseed team group tidak lengkap.');
  }

  const [{ resetCount }, poolMembers] = await Promise.all([
    resetGeneratedTeamGroupMatchesIfEditable({ stageId, userId }),
    fetchTournamentTeamGroupPoolMembers({ stageId, userId }),
  ]);

  const currentMember = poolMembers.find((row) => row.id === memberId);
  if (!currentMember?.id) {
    throw new Error('Ahli team group tidak ditemui.');
  }

  const membersInPool = [...poolMembers]
    .filter((row) => row.pool_id === currentMember.pool_id)
    .sort(sortTeamGroupPoolMembersForManualEdit);

  const currentIndex = membersInPool.findIndex((row) => row.id === memberId);
  if (currentIndex < 0) {
    throw new Error('Kedudukan team dalam pool tidak sah.');
  }

  const targetIndex = normalizedDirection === 'up'
    ? currentIndex - 1
    : currentIndex + 1;

  if (targetIndex < 0 || targetIndex >= membersInPool.length) {
    return { success: true, resetCount };
  }

  const reordered = [...membersInPool];
  const [selected] = reordered.splice(currentIndex, 1);
  reordered.splice(targetIndex, 0, selected);

  await Promise.all(reordered.map(async (member, index) => {
    const { error } = await supabase
      .from('tournament_team_group_pool_members')
      .update({ seed_number: index + 1 })
      .eq('id', member.id)
      .eq('stage_id', stageId)
      .eq('user_id', userId);

    if (error) throw error;
  }));
  await clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });

  return {
    success: true,
    resetCount,
  };
};

export const reorderTournamentTeamGroupStandingOverride = async ({
  tournamentId,
  stageId,
  poolId,
  userId,
  teamId,
  direction,
}) => {
  const normalizedDirection = String(direction || '').trim().toLowerCase();
  if (!tournamentId || !stageId || !poolId || !userId || !teamId || !['up', 'down'].includes(normalizedDirection)) {
    throw new Error('Maklumat tiebreak override team tidak lengkap.');
  }

  await assertTournamentTeamGroupStageEditable({ stageId, userId });

  const summary = await fetchTournamentTeamGroupStageSummary({
    tournamentId,
    stageId,
    userId,
  });

  const poolStanding = (summary?.standings || []).find((entry) => entry.pool?.id === poolId);
  if (!poolStanding?.pool?.id) {
    throw new Error('Pool standing team tidak ditemui.');
  }

  if ((poolStanding.matches || []).filter((match) => String(match?.match_status || '').trim().toLowerCase() === TEAM_GROUP_STAGE_MATCH_STATUS.COMPLETED).length === 0) {
    throw new Error('Manual tiebreak override hanya relevan selepas ada result team group match.');
  }

  const currentOrder = (poolStanding.rows || []).map((row) => String(row.team_id));
  const currentIndex = currentOrder.indexOf(String(teamId));
  if (currentIndex < 0) {
    throw new Error('Team tidak ditemui dalam standing pool ini.');
  }

  const targetIndex = normalizedDirection === 'up'
    ? currentIndex - 1
    : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= currentOrder.length) {
    return { success: true };
  }

  const reordered = [...currentOrder];
  const [selected] = reordered.splice(currentIndex, 1);
  reordered.splice(targetIndex, 0, selected);

  await patchTournamentTeamGroupPoolSettings({
    poolId,
    stageId,
    userId,
    mutate: (currentSettings) => ({
      ...(currentSettings || {}),
      [getTeamGroupStandingOverrideKey()]: reordered,
    }),
  });

  await clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });

  return { success: true };
};

export const clearTournamentTeamGroupStandingOverride = async ({
  stageId,
  poolId,
  userId,
}) => {
  if (!stageId || !poolId || !userId) {
    throw new Error('Maklumat clear tiebreak override team tidak lengkap.');
  }

  await assertTournamentTeamGroupStageEditable({ stageId, userId });

  await patchTournamentTeamGroupPoolSettings({
    poolId,
    stageId,
    userId,
    mutate: (currentSettings) => {
      const nextSettings = { ...(currentSettings || {}) };
      delete nextSettings[getTeamGroupStandingOverrideKey()];
      return nextSettings;
    },
  });

  await clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });

  return { success: true };
};

export const confirmTournamentTeamGroupQualificationReview = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  await assertTournamentTeamGroupStageEditable({ stageId, userId });
  const summary = await fetchTournamentTeamGroupStageSummary({
    tournamentId,
    stageId,
    userId,
  });

  if (!summary?.readiness?.canGenerateKnockout) {
    throw new Error(summary?.readiness?.message || 'Team group stage belum sedia untuk review qualifier.');
  }

  const qualificationSignature = buildTeamGroupQualificationSignature(summary.qualifiers || []);

  const updatedStage = await patchTournamentStageSettings({
    stageId,
    userId,
    mutate: (currentSettings) => ({
      ...(currentSettings || {}),
      qualification_review: {
        confirmed_at: new Date().toISOString(),
        qualification_signature: qualificationSignature,
        qualifier_count: (summary.qualifiers || []).length,
        qualifier_ids: (summary.qualifiers || []).map((qualifier) => qualifier.team_id),
      },
    }),
  });

  return updatedStage;
};

export const resetTournamentTeamGroupQualificationReview = async ({
  stageId,
  userId,
}) => {
  await assertTournamentTeamGroupStageEditable({ stageId, userId });
  return clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });
};

export const generateTournamentTeamGroupMatches = async ({
  stageId,
  userId,
}) => {
  await assertTournamentTeamGroupStageEditable({ stageId, userId });
  const [pools, poolMembers, existingMatches] = await Promise.all([
    fetchTournamentTeamGroupPools({ stageId, userId }),
    fetchTournamentTeamGroupPoolMembers({ stageId, userId }),
    fetchTournamentTeamGroupMatches({ stageId, userId }),
  ]);

  if (pools.length < 2) {
    throw new Error('Sediakan group pools dahulu sebelum jana team round robin matches.');
  }

  if (poolMembers.length < 2) {
    throw new Error('Assign team ke group dahulu sebelum jana team round robin matches.');
  }

  const hasCompletedMatches = existingMatches.some((match) => match?.match_status === TEAM_GROUP_STAGE_MATCH_STATUS.COMPLETED);
  if (hasCompletedMatches) {
    throw new Error('Tidak boleh jana semula team group matches selepas ada result yang telah selesai.');
  }

  const generatedMatches = generateRoundRobinTeamMatchesForPools({
    pools,
    poolMembers,
  });

  const deleteResult = await supabase
    .from('tournament_team_group_matches')
    .delete()
    .eq('stage_id', stageId)
    .eq('user_id', userId);

  if (deleteResult.error) throw deleteResult.error;

  if (generatedMatches.length === 0) {
    return [];
  }

  const payload = generatedMatches.map((match) => ({
    stage_id: stageId,
    pool_id: match.pool_id,
    user_id: userId,
    round_index: match.round_index,
    match_index: match.match_index,
    team_a_id: match.team_a_id,
    team_b_id: match.team_b_id,
    match_status: TEAM_GROUP_STAGE_MATCH_STATUS.READY,
  }));

  const { data, error } = await supabase
    .from('tournament_team_group_matches')
    .insert(payload)
    .select(tournamentTeamGroupMatchSelectFields);

  if (error) throw error;
  await clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });
  return Array.isArray(data) ? data : [];
};

export const saveTournamentTeamGroupMatchResult = async ({
  tournamentId,
  stageId,
  matchId,
  userId,
  scoreA,
  scoreB,
}) => {
  await assertTournamentTeamGroupStageEditable({ stageId, userId });
  const [stageContext, { data: match, error: matchError }] = await Promise.all([
    fetchTournamentTeamStageContext({
      tournamentId,
      stageId,
      userId,
    }),
    supabase
      .from('tournament_team_group_matches')
      .select(tournamentTeamGroupMatchSelectFields)
      .eq('id', matchId)
      .eq('stage_id', stageId)
      .eq('user_id', userId)
      .single(),
  ]);
  const tournament = stageContext?.tournament;

  if (matchError) throw matchError;

  if (!match?.team_a_id || !match?.team_b_id) {
    throw new Error('Team group match slot belum lengkap.');
  }

  const settings = normalizeTournamentTeamGroupStageSettings(tournament?.settings_json, tournament);
  const validation = validateMatchScore({
    matchFormat: settings.match_format,
    scoreA,
    scoreB,
  });

  if (!validation.isValid || !validation.normalized) {
    throw new Error(validation.reason || 'Score team group match tidak sah.');
  }

  const winnerTeamId = validation.normalized.winnerSide === 'A'
    ? match.team_a_id
    : match.team_b_id;

  const { data, error } = await supabase
    .from('tournament_team_group_matches')
    .update({
      score_a: validation.normalized.scoreA,
      score_b: validation.normalized.scoreB,
      winner_team_id: winnerTeamId,
      match_status: TEAM_GROUP_STAGE_MATCH_STATUS.COMPLETED,
      completed_at: new Date().toISOString(),
    })
    .eq('id', matchId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .select(tournamentTeamGroupMatchSelectFields)
    .single();

  if (error) throw error;

  const allMatches = await fetchTournamentTeamGroupMatches({ stageId, userId });
  const nextStageStatus = allMatches.length > 0
    && allMatches.every((groupMatch) => String(groupMatch?.match_status || '').trim().toLowerCase() === TEAM_GROUP_STAGE_MATCH_STATUS.COMPLETED)
    ? TOURNAMENT_STAGE_STATUS.COMPLETED
    : TOURNAMENT_STAGE_STATUS.ONGOING;

  await updateTournamentStageStatus({
    stageId,
    userId,
    status: nextStageStatus,
  });
  await clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });

  return data;
};

export const clearTournamentTeamGroupMatchResult = async ({
  stageId,
  matchId,
  userId,
}) => {
  await assertTournamentTeamGroupStageEditable({ stageId, userId });
  const { data, error } = await supabase
    .from('tournament_team_group_matches')
    .update({
      score_a: null,
      score_b: null,
      winner_team_id: null,
      match_status: TEAM_GROUP_STAGE_MATCH_STATUS.READY,
      completed_at: null,
    })
    .eq('id', matchId)
    .eq('stage_id', stageId)
    .eq('user_id', userId)
    .select(tournamentTeamGroupMatchSelectFields)
    .single();

  if (error) throw error;

  await updateTournamentStageStatus({
    stageId,
    userId,
    status: TOURNAMENT_STAGE_STATUS.ONGOING,
  });
  await clearTournamentTeamGroupQualificationReview({
    stageId,
    userId,
  });

  return data;
};

export const createTeamKnockoutFromGroupStage = async ({
  tournamentId,
  stageId,
  userId,
}) => {
  const groupSummary = await fetchTournamentTeamGroupStageSummary({
    tournamentId,
    stageId,
    userId,
  });

  if (!groupSummary?.stage?.id || groupSummary.stage.stage_type !== TOURNAMENT_STAGE_TYPE.GROUP_STAGE) {
    throw new Error('Stage group team tidak sah untuk handoff knockout.');
  }

  if (!groupSummary.readiness.canGenerateKnockout) {
    throw new Error(groupSummary.readiness.message || 'Team group stage belum sedia untuk knockout handoff.');
  }

  if (!groupSummary.readiness.reviewConfirmed) {
    throw new Error('Sahkan qualification review team dahulu sebelum jana knockout stage.');
  }

  if (groupSummary.readiness.knockoutAlreadyGenerated) {
    throw new Error('Knockout stage team sudah dijana. Gunakan tab Bracket untuk teruskan workflow seterusnya.');
  }

  const knockoutStage = await fetchTournamentTeamBracketStage({
    tournamentId,
    userId,
    tournament: groupSummary.tournament,
  });

  const existingSnapshot = await fetchLatestTournamentTeamBracketSnapshot({ tournamentId, userId });
  if (existingSnapshot?.id && existingSnapshot.snapshot_status === 'prepared') {
    const { error: archiveError } = await supabase
      .from('tournament_team_bracket_snapshots')
      .update({ snapshot_status: 'archived' })
      .eq('stage_id', knockoutStage.id)
      .eq('user_id', userId)
      .eq('snapshot_status', 'prepared');
    if (archiveError) throw archiveError;
  }

  const teamMap = new Map((groupSummary.teams || []).map((team) => [team.id, team]));
  const seededTeams = groupSummary.qualifiers.map((qualifier) => {
    const team = teamMap.get(qualifier.team_id);
    if (!team?.id) {
      throw new Error(`Team qualifier ${qualifier.team_name || qualifier.team_id} tidak ditemui.`);
    }

    return {
      ...team,
      seed_number: qualifier.qualification_seed,
    };
  });

  const snapshotData = buildTournamentTeamBracketInputSnapshot({
    tournament: groupSummary.tournament,
    teams: seededTeams,
    stage: knockoutStage,
  });

  const { data: createdSnapshot, error: createSnapshotError } = await supabase
    .from('tournament_team_bracket_snapshots')
    .insert({
      tournament_id: tournamentId,
      stage_id: knockoutStage.id,
      user_id: userId,
      bracket_type: 'single_elimination',
      snapshot_status: 'prepared',
      team_count: Number(snapshotData?.readiness?.ready_team_count || seededTeams.length),
      seeded_count: Number(snapshotData?.teams?.length || seededTeams.length),
      snapshot_json: {
        ...snapshotData,
        source_stage: {
          id: groupSummary.stage.id,
          type: groupSummary.stage.stage_type,
          qualifiers: groupSummary.qualifiers,
        },
      },
    })
    .select(tournamentTeamBracketSnapshotSelectFields)
    .single();

  if (createSnapshotError) throw createSnapshotError;

  await archivePreparedTeamRunRows({
    stageId: knockoutStage.id,
    tournamentId,
    userId,
  });

  const createdRun = await createTeamBracketRunFromPreparedSnapshot({
    tournamentId,
    userId,
    stageId: knockoutStage.id,
    snapshot: createdSnapshot,
  });

  await updateTournamentStageStatus({
    stageId: groupSummary.stage.id,
    userId,
    status: TOURNAMENT_STAGE_STATUS.COMPLETED,
  });

  await updateTournamentStageStatus({
    stageId: knockoutStage.id,
    userId,
    status: TOURNAMENT_STAGE_STATUS.READY,
  });

  return {
    snapshot: createdSnapshot,
    run: createdRun,
    qualifiers: groupSummary.qualifiers,
  };
};

export const createTournamentParticipant = async ({
  tournamentId,
  userId,
  values,
}) => {
  const participantProfile = await resolveParticipantProfileForCreate({
    tournamentId,
    userId,
    values,
  });

  const payload = {
    tournament_id: tournamentId,
    user_id: userId,
    profile_id: participantProfile.id,
    display_name: assertValidParticipantIgn(participantProfile?.ign || values?.display_name || ''),
    phone_number: String(values?.phone_number || '').trim() || null,
    registration_status: String(values?.registration_status || 'registered'),
    payment_status: String(values?.payment_status || 'unpaid'),
    check_in_status: String(values?.check_in_status || 'not_checked_in'),
    notes: String(values?.notes || '').trim() || null,
  };

  const { data, error } = await supabase
    .from('tournament_participants')
    .insert(payload)
    .select(tournamentParticipantSelectFields)
    .single();

  if (error) throw error;

  await touchParticipantProfileLastJoinedAt({
    profileId: participantProfile.id,
    userId,
  });

  try {
    await syncParticipantProfileGamifyState({
      userId,
      profileIds: [participantProfile.id],
      sourceTournamentId: tournamentId,
    });
  } catch (syncError) {
    logParticipantGamifySyncWarning({
      userId,
      profileIds: [participantProfile.id],
      source: 'create_tournament_participant',
      error: syncError,
    });
  }

  return data;
};

export const updateTournamentParticipant = async ({
  participantId,
  userId,
  values,
  tournamentId,
}) => {
  const { data: currentParticipant, error: currentParticipantError } = await supabase
    .from('tournament_participants')
    .select('id, profile_id, display_name')
    .eq('id', participantId)
    .eq('user_id', userId)
    .eq('tournament_id', tournamentId)
    .maybeSingle();

  if (currentParticipantError) throw currentParticipantError;
  if (!currentParticipant?.id) {
    throw new Error('Participant tidak ditemui.');
  }

  const payload = {};
  const nextDisplayName = values?.display_name !== undefined
    ? assertValidParticipantIgn(values.display_name)
    : currentParticipant.display_name;

  if (values?.display_name !== undefined) {
    payload.display_name = nextDisplayName;
  }

  if (values?.phone_number !== undefined) {
    payload.phone_number = String(values.phone_number || '').trim() || null;
  }

  if (values?.registration_status !== undefined) {
    payload.registration_status = String(values.registration_status || '').trim() || 'registered';
    if (payload.registration_status === 'dropped') {
      payload.seed_number = null;
    }
  }

  if (values?.payment_status !== undefined) {
    payload.payment_status = String(values.payment_status || '').trim() || 'unpaid';
  }

  if (values?.check_in_status !== undefined) {
    payload.check_in_status = String(values.check_in_status || '').trim() || 'not_checked_in';
  }

  if (values?.seed_number !== undefined) {
    if (values.seed_number === null || values.seed_number === '') {
      payload.seed_number = null;
    } else {
      const normalized = normalizeSeedNumberInput(values.seed_number);
      if (!normalized.isValid) {
        throw new Error(normalized.reason || 'Seed number tidak sah.');
      }
      payload.seed_number = normalized.value;
    }
  }

  if (values?.notes !== undefined) {
    payload.notes = String(values.notes || '').trim() || null;
  }

  await assertParticipantNotAlreadyInTournament({
    tournamentId,
    userId,
    ign: nextDisplayName,
    profileId: currentParticipant.profile_id,
    excludeParticipantId: currentParticipant.id,
  });

  const { data, error } = await supabase
    .from('tournament_participants')
    .update(payload)
    .eq('id', participantId)
    .eq('user_id', userId)
    .eq('tournament_id', tournamentId)
    .select(tournamentParticipantSelectFields)
    .single();

  if (error) throw error;
  return data;
};

export const bulkAssignTournamentSeeds = async ({
  tournamentId,
  userId,
  assignments,
}) => {
  if (!Array.isArray(assignments) || assignments.length === 0) {
    return { updatedCount: 0 };
  }

  for (const assignment of assignments) {
    const normalized = normalizeSeedNumberInput(assignment?.seedNumber);
    if (!normalized.isValid || normalized.value === null) {
      throw new Error(normalized.reason || 'Seed number tidak sah.');
    }

    const { error } = await supabase
      .from('tournament_participants')
      .update({ seed_number: normalized.value })
      .eq('id', assignment.participantId)
      .eq('tournament_id', tournamentId)
      .eq('user_id', userId)
      .eq('registration_status', 'registered');

    if (error) throw error;
  }

  return { updatedCount: assignments.length };
};

export const autoAssignTournamentSeeds = async ({
  tournamentId,
  userId,
}) => {
  const participants = await fetchTournamentParticipants({ tournamentId, userId });
  const assignments = buildAutoSeedAssignments(participants);
  return bulkAssignTournamentSeeds({
    tournamentId,
    userId,
    assignments,
  });
};

export const clearTournamentSeeds = async ({
  tournamentId,
  userId,
}) => {
  const { error } = await supabase
    .from('tournament_participants')
    .update({ seed_number: null })
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId);

  if (error) throw error;
  return true;
};

export const prepareTournamentTeamBracketSnapshot = async ({
  tournamentId,
  userId,
  forceReprepare = false,
}) => {
  const tournament = await assertTeamSingleEliminationTournamentContext({ tournamentId, userId });
  const teams = await fetchTournamentTeams({ tournamentId, userId });
  const readiness = validateTournamentTeamBracketReadiness({ tournament, teams });

  if (!readiness.supportedBracket) {
    throw new Error('Team bracket v1 currently supports Single Elimination only.');
  }

  if (!readiness.canPrepare) {
    throw new Error(readiness.message || 'Team bracket input is not ready.');
  }

  const stage = await fetchTournamentTeamBracketStage({
    tournamentId,
    userId,
    tournament,
  });

  const existingSnapshot = await fetchLatestTournamentTeamBracketSnapshot({ tournamentId, userId });
  if (existingSnapshot?.id && existingSnapshot.snapshot_status === 'prepared' && !forceReprepare) {
    throw new Error('Prepared team snapshot already exists. Confirm to create a new snapshot.');
  }

  if (existingSnapshot?.id && existingSnapshot.snapshot_status === 'prepared') {
    const { error: archiveError } = await supabase
      .from('tournament_team_bracket_snapshots')
      .update({ snapshot_status: 'archived' })
      .eq('stage_id', stage.id)
      .eq('user_id', userId)
      .eq('snapshot_status', 'prepared');
    if (archiveError) throw archiveError;
  }

  const snapshotData = buildTournamentTeamBracketInputSnapshot({
    tournament,
    teams,
    stage,
  });

  const { data, error } = await supabase
    .from('tournament_team_bracket_snapshots')
    .insert({
      tournament_id: tournamentId,
      stage_id: stage.id,
      user_id: userId,
      bracket_type: 'single_elimination',
      snapshot_status: 'prepared',
      team_count: Number(snapshotData?.readiness?.ready_team_count || 0),
      seeded_count: Number(snapshotData?.teams?.length || 0),
      snapshot_json: snapshotData,
    })
    .select(tournamentTeamBracketSnapshotSelectFields)
    .single();

  if (error) throw error;

  await updateTournamentStageStatus({
    stageId: stage.id,
    userId,
    status: TOURNAMENT_STAGE_STATUS.READY,
  });

  return data;
};

const archivePreparedTeamRunRows = async ({
  stageId,
  tournamentId,
  userId,
}) => {
  const { data: preparedRuns, error: preparedRunsError } = await supabase
    .from('tournament_team_bracket_runs')
    .select('id')
    .eq('stage_id', stageId)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .eq('status', RUN_STATUS.PREPARED);

  if (preparedRunsError) throw preparedRunsError;

  const runs = Array.isArray(preparedRuns) ? preparedRuns : [];
  if (runs.length === 0) return [];

  const { error: archiveError } = await supabase
    .from('tournament_team_bracket_runs')
    .update({ status: RUN_STATUS.ARCHIVED })
    .eq('stage_id', stageId)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .eq('status', RUN_STATUS.PREPARED);

  if (archiveError) throw archiveError;
  return runs;
};

const createTeamBracketRunFromPreparedSnapshot = async ({
  tournamentId,
  userId,
  stageId,
  snapshot,
}) => {
  const skeleton = generateTeamSingleEliminationMatchSkeleton(snapshot);

  const { data: createdRun, error: createRunError } = await supabase
    .from('tournament_team_bracket_runs')
    .insert({
      tournament_id: tournamentId,
      stage_id: stageId,
      user_id: userId,
      snapshot_id: snapshot.id,
      bracket_type: snapshot.bracket_type,
      status: RUN_STATUS.PREPARED,
      total_rounds: skeleton.total_rounds,
      team_count: skeleton.team_count,
    })
    .select(tournamentTeamBracketRunSelectFields)
    .single();

  if (createRunError) throw createRunError;

  const matchRows = skeleton.matches.map((match) => ({
    run_id: createdRun.id,
    tournament_id: tournamentId,
    stage_id: stageId,
    user_id: userId,
    round_index: match.round_index,
    match_index: match.match_index,
    source_snapshot_id: snapshot.id,
    seed_a: match.seed_a,
    seed_b: match.seed_b,
    team_a_name: match.team_a_name,
    team_b_name: match.team_b_name,
    team_a_snapshot_ref: match.team_a_snapshot_ref,
    team_b_snapshot_ref: match.team_b_snapshot_ref,
    match_status: match.match_status,
  }));

  const { data: insertedMatches, error: insertMatchesError } = await supabase
    .from('tournament_team_bracket_matches')
    .insert(matchRows)
    .select('id, round_index, match_index');

  if (insertMatchesError) throw insertMatchesError;

  const matchIdByPosition = new Map(
    (Array.isArray(insertedMatches) ? insertedMatches : []).map((match) => [
      `${match.round_index}:${match.match_index}`,
      match.id,
    ])
  );

  for (const match of skeleton.matches) {
    if (!match.next_round_index || !match.next_match_index) continue;
    const matchId = matchIdByPosition.get(`${match.round_index}:${match.match_index}`);
    const winnerTargetId = matchIdByPosition.get(`${match.next_round_index}:${match.next_match_index}`);
    if (!matchId || !winnerTargetId) continue;

    const { error: updateTargetError } = await supabase
      .from('tournament_team_bracket_matches')
      .update({ winner_slot_target_id: winnerTargetId })
      .eq('id', matchId)
      .eq('run_id', createdRun.id)
      .eq('user_id', userId);

    if (updateTargetError) throw updateTargetError;
  }

  await updateTournamentStageStatus({
    stageId,
    userId,
    status: TOURNAMENT_STAGE_STATUS.ONGOING,
  });

  try {
    await syncTournamentStatusFromRunTransition({
      tournamentId,
      userId,
      runStatus: createdRun?.status || RUN_STATUS.PREPARED,
    });
  } catch (syncError) {
    logTournamentStatusSyncWarning({
      tournamentId,
      userId,
      source: 'team_run_generation',
      runStatus: createdRun?.status || RUN_STATUS.PREPARED,
      nextStatus: 'ongoing',
      error: syncError,
    });
  }

  return createdRun;
};

export const createTournamentTeamBracketRunFromSnapshot = async ({
  tournamentId,
  userId,
  forceRegenerate = false,
}) => {
  await assertTeamSingleEliminationTournamentContext({ tournamentId, userId });
  const stage = await fetchTournamentTeamBracketStage({ tournamentId, userId });
  const snapshot = await fetchLatestTournamentTeamBracketSnapshot({ tournamentId, userId });

  if (!snapshot?.id || snapshot.snapshot_status !== 'prepared') {
    throw new Error('Prepared team snapshot not found. Prepare snapshot first.');
  }

  const existingRun = await fetchLatestTournamentTeamBracketRun({ tournamentId, userId });
  if (existingRun?.id && isRunFinalized(existingRun)) {
    throw new Error('Team run already finalized and locked. Regeneration is disabled.');
  }

  if (existingRun?.id && String(existingRun.status || '').trim() === RUN_STATUS.PREPARED) {
    const isSameSnapshot = existingRun.snapshot_id === snapshot.id;
    if (isSameSnapshot && !forceRegenerate) {
      return { run: existingRun, reused: true };
    }

    if (!isSameSnapshot && !forceRegenerate) {
      throw new Error('Prepared team bracket run already exists. Confirm to regenerate from latest snapshot.');
    }

    await archivePreparedTeamRunRows({
      stageId: stage.id,
      tournamentId,
      userId,
    });
  }

  const run = await createTeamBracketRunFromPreparedSnapshot({
    tournamentId,
    userId,
    stageId: stage.id,
    snapshot,
  });

  return { run, reused: false };
};

const getTeamMatchNotReadyMessage = (matchStatus) => {
  const normalized = String(matchStatus || '').trim();
  if (normalized === MATCH_STATUS.LOCKED) {
    return 'Team match is locked for a future round.';
  }
  if (normalized === MATCH_STATUS.PENDING) {
    return 'Team match is not ready. Team slots are incomplete.';
  }
  return 'Team match is not eligible for winner assignment.';
};

const getTeamTargetSlotFields = (targetSlot) => (
  targetSlot === 'A'
    ? {
      nameField: 'team_a_name',
      seedField: 'seed_a',
      refField: 'team_a_snapshot_ref',
    }
    : {
      nameField: 'team_b_name',
      seedField: 'seed_b',
      refField: 'team_b_snapshot_ref',
    }
);

const fetchEditableTeamBracketRunOrThrow = async ({
  runId,
  tournamentId,
  userId,
}) => {
  const { data: run, error: runError } = await supabase
    .from('tournament_team_bracket_runs')
    .select(tournamentTeamBracketRunSelectFields)
    .eq('id', runId)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .single();

  if (runError) throw runError;

  if (!run?.id) {
    throw new Error('Team bracket run not found.');
  }

  if (run.bracket_type !== 'single_elimination') {
    throw new Error('Team bracket progression currently supports Single Elimination only.');
  }

  if (!isRunEditable(run)) {
    throw new Error('Team bracket run is not in an editable state.');
  }

  return run;
};

const getTeamResetBlockedMessage = ({
  hasCurrentWinner,
  slotExistingName,
  currentWinnerName,
  targetMatch,
}) => {
  if (!hasCurrentWinner) {
    return 'Team match has no winner result to reopen.';
  }

  if (!targetMatch) return '';

  if (!slotExistingName && isTeamDownstreamLockedForCorrection(targetMatch)) {
    return 'Downstream team match already depends on this progression.';
  }

  if (slotExistingName && slotExistingName !== currentWinnerName) {
    return 'Downstream slot no longer matches this winner.';
  }

  if (slotExistingName === currentWinnerName && isTeamDownstreamLockedForCorrection(targetMatch)) {
    return 'Cannot reopen team match because downstream match already has confirmed progression.';
  }

  return '';
};

export const assignTournamentTeamMatchWinner = async ({
  runId,
  tournamentId,
  userId,
  matchId,
  selectedSide,
  scoreA,
  scoreB,
  matchFormat,
}) => {
  const run = await fetchEditableTeamBracketRunOrThrow({ runId, tournamentId, userId });
  const matches = await fetchTournamentTeamBracketMatches({ runId: run.id, userId });
  const currentMatch = matches.find((match) => match.id === matchId);

  if (!currentMatch) {
    throw new Error('Team match not found in current run.');
  }

  if (!canAssignTeamWinner(currentMatch)) {
    throw new Error(getTeamMatchNotReadyMessage(currentMatch.match_status));
  }

  const normalizedMatchFormat = normalizeMatchFormat(matchFormat);
  const normalizedSelectedSide = String(selectedSide || '').trim().toUpperCase();
  const hasScoreInput = scoreA !== undefined || scoreB !== undefined;

  let winnerPayload = null;
  let nextScoreA = null;
  let nextScoreB = null;

  if (normalizedSelectedSide === 'BYE') {
    winnerPayload = resolveTeamMatchWinnerPayload(currentMatch, 'BYE');
  } else if (hasScoreInput) {
    const validation = validateMatchScore({
      matchFormat: normalizedMatchFormat,
      scoreA,
      scoreB,
    });

    if (!validation.isValid || !validation.normalized) {
      throw new Error(validation.reason || 'Invalid team score input.');
    }

    winnerPayload = resolveTeamMatchWinnerPayload(
      currentMatch,
      validation.normalized.winnerSide
    );
    nextScoreA = validation.normalized.scoreA;
    nextScoreB = validation.normalized.scoreB;
  } else {
    if (!isManualWinnerAllowed(normalizedMatchFormat)) {
      throw new Error('Score input is required for BO3/BO5 team matches.');
    }
    winnerPayload = resolveTeamMatchWinnerPayload(currentMatch, normalizedSelectedSide);
    if (winnerPayload.winner_source_slot === 'A') {
      nextScoreA = 1;
      nextScoreB = 0;
    } else if (winnerPayload.winner_source_slot === 'B') {
      nextScoreA = 0;
      nextScoreB = 1;
    }
  }

  const oldWinnerName = String(currentMatch.winner_team_name || '').trim();
  const oldScoreA = Number.isInteger(currentMatch.score_a) ? currentMatch.score_a : null;
  const oldScoreB = Number.isInteger(currentMatch.score_b) ? currentMatch.score_b : null;
  const nextWinnerName = String(winnerPayload.winner_team_name || '').trim();

  if (
    oldWinnerName
    && oldWinnerName === nextWinnerName
    && oldScoreA === nextScoreA
    && oldScoreB === nextScoreB
  ) {
    return {
      updated: false,
      reused: true,
      matchId: currentMatch.id,
      winner: winnerPayload,
      score: { scoreA: oldScoreA, scoreB: oldScoreB },
    };
  }

  let targetMatch = null;
  let targetSlot = null;
  let targetUpdatePayload = null;
  let previousTargetPayload = null;

  if (currentMatch.winner_slot_target_id) {
    targetMatch = matches.find((match) => match.id === currentMatch.winner_slot_target_id);
    if (!targetMatch) {
      throw new Error('Next round team match target is missing.');
    }

    targetSlot = getTeamPropagationTargetSlot(currentMatch.match_index);
    const { nameField, seedField, refField } = getTeamTargetSlotFields(targetSlot);
    const slotExistingName = String(targetMatch?.[nameField] || '').trim();

    if (
      isTeamDownstreamLockedForCorrection(targetMatch)
      && slotExistingName !== nextWinnerName
    ) {
      throw new Error('Cannot assign winner because next-round progression already depends on this team match.');
    }

    const overwriteDecision = canOverwriteTeamDownstreamSlot({
      targetMatch,
      targetSlot,
      oldWinnerName,
      newWinnerName: winnerPayload.winner_team_name,
    });

    if (!overwriteDecision.canOverwrite) {
      throw new Error(overwriteDecision.reason || 'Downstream slot is not safe to overwrite.');
    }

    previousTargetPayload = {
      [nameField]: targetMatch[nameField],
      [seedField]: targetMatch[seedField],
      [refField]: targetMatch[refField],
      match_status: targetMatch.match_status,
    };

    const candidateTarget = {
      ...targetMatch,
      [nameField]: winnerPayload.winner_team_name,
      [seedField]: winnerPayload.winner_seed_number,
      [refField]: winnerPayload.winner_snapshot_ref,
    };

    targetUpdatePayload = {
      [nameField]: winnerPayload.winner_team_name,
      [seedField]: winnerPayload.winner_seed_number,
      [refField]: winnerPayload.winner_snapshot_ref,
      match_status: resolveTeamMatchStatus(candidateTarget),
    };

    const { error: updateTargetError } = await supabase
      .from('tournament_team_bracket_matches')
      .update(targetUpdatePayload)
      .eq('id', targetMatch.id)
      .eq('run_id', run.id)
      .eq('tournament_id', tournamentId)
      .eq('user_id', userId);

    if (updateTargetError) throw updateTargetError;
  }

  const currentMatchUpdatePayload = {
    score_a: Number.isInteger(nextScoreA) ? nextScoreA : null,
    score_b: Number.isInteger(nextScoreB) ? nextScoreB : null,
    winner_team_name: winnerPayload.winner_team_name,
    winner_seed_number: winnerPayload.winner_seed_number,
    winner_source_slot: winnerPayload.winner_source_slot,
    winner_snapshot_ref: winnerPayload.winner_snapshot_ref,
    completed_at: new Date().toISOString(),
    match_status: MATCH_STATUS.COMPLETED,
  };

  const { error: updateCurrentError } = await supabase
    .from('tournament_team_bracket_matches')
    .update(currentMatchUpdatePayload)
    .eq('id', currentMatch.id)
    .eq('run_id', run.id)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId);

  if (updateCurrentError) {
    if (targetMatch?.id && targetUpdatePayload && previousTargetPayload) {
      await supabase
        .from('tournament_team_bracket_matches')
        .update(previousTargetPayload)
        .eq('id', targetMatch.id)
        .eq('run_id', run.id)
        .eq('tournament_id', tournamentId)
        .eq('user_id', userId);
    }
    throw updateCurrentError;
  }

  return {
    updated: true,
    reused: false,
    matchId: currentMatch.id,
    winner: winnerPayload,
    score: {
      scoreA: currentMatchUpdatePayload.score_a,
      scoreB: currentMatchUpdatePayload.score_b,
    },
    propagated: Boolean(targetMatch?.id),
    targetMatchId: targetMatch?.id || null,
    targetSlot,
  };
};

export const resetTournamentTeamMatchResult = async ({
  runId,
  tournamentId,
  userId,
  matchId,
}) => {
  const run = await fetchEditableTeamBracketRunOrThrow({ runId, tournamentId, userId });
  const matches = await fetchTournamentTeamBracketMatches({ runId: run.id, userId });
  const currentMatch = matches.find((match) => match.id === matchId);

  if (!currentMatch) {
    throw new Error('Team match not found in current run.');
  }

  if (!canResetTeamMatch(currentMatch)) {
    throw new Error('Only completed team matches can be reopened.');
  }

  const currentWinnerName = String(currentMatch.winner_team_name || '').trim();
  const hasCurrentWinner = currentWinnerName.length > 0;

  let targetMatch = null;
  let targetSlot = null;
  let targetUpdatePayload = null;
  let previousTargetPayload = null;

  if (currentMatch.winner_slot_target_id) {
    targetMatch = matches.find((match) => match.id === currentMatch.winner_slot_target_id);
    if (!targetMatch) {
      throw new Error('Downstream team match target is missing.');
    }

    targetSlot = getTeamPropagationTargetSlot(currentMatch.match_index);
    const { nameField, seedField, refField } = getTeamTargetSlotFields(targetSlot);
    const slotExistingName = String(targetMatch?.[nameField] || '').trim();
    const blockedMessage = getTeamResetBlockedMessage({
      hasCurrentWinner,
      slotExistingName,
      currentWinnerName,
      targetMatch,
    });
    if (blockedMessage) {
      throw new Error(blockedMessage);
    }

    if (slotExistingName === currentWinnerName) {
      previousTargetPayload = {
        [nameField]: targetMatch[nameField],
        [seedField]: targetMatch[seedField],
        [refField]: targetMatch[refField],
        match_status: targetMatch.match_status,
      };

      const candidateTarget = {
        ...targetMatch,
        [nameField]: null,
        [seedField]: null,
        [refField]: null,
      };

      targetUpdatePayload = {
        [nameField]: null,
        [seedField]: null,
        [refField]: null,
        match_status: resolveTeamMatchStatus(candidateTarget),
      };

      const { error: updateTargetError } = await supabase
        .from('tournament_team_bracket_matches')
        .update(targetUpdatePayload)
        .eq('id', targetMatch.id)
        .eq('run_id', run.id)
        .eq('tournament_id', tournamentId)
        .eq('user_id', userId);

      if (updateTargetError) throw updateTargetError;
    }
  }

  const currentResetPayload = buildResetTeamMatchPayload(currentMatch);

  const { error: updateCurrentError } = await supabase
    .from('tournament_team_bracket_matches')
    .update(currentResetPayload)
    .eq('id', currentMatch.id)
    .eq('run_id', run.id)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId);

  if (updateCurrentError) {
    if (targetMatch?.id && targetUpdatePayload && previousTargetPayload) {
      await supabase
        .from('tournament_team_bracket_matches')
        .update(previousTargetPayload)
        .eq('id', targetMatch.id)
        .eq('run_id', run.id)
        .eq('tournament_id', tournamentId)
        .eq('user_id', userId);
    }
    throw updateCurrentError;
  }

  return {
    updated: true,
    matchId: currentMatch.id,
    reopened: true,
    clearedDownstream: Boolean(targetUpdatePayload),
    targetMatchId: targetMatch?.id || null,
    targetSlot,
  };
};

export const fetchTournamentTeamRunCompletionSummary = async ({
  tournamentId,
  userId,
}) => {
  const run = await fetchLatestTournamentTeamBracketRun({ tournamentId, userId });
  if (!run?.id) {
    return {
      run: null,
      summary: getTeamRunCompletionSummary({ run: null, matches: [] }),
    };
  }

  const matches = await fetchTournamentTeamBracketMatches({ runId: run.id, userId });
  return {
    run,
    summary: getTeamRunCompletionSummary({
      run,
      matches,
    }),
  };
};

export const finalizeTournamentTeamBracketRun = async ({
  runId,
  tournamentId,
  userId,
}) => {
  const tournament = await assertTeamBracketTournamentContext({ tournamentId, userId });
  const run = await fetchEditableTeamBracketRunOrThrow({ runId, tournamentId, userId });

  if (!canTransitionRunStatus(run.status, RUN_STATUS.COMPLETED)) {
    throw new Error('Team run status is not eligible for completion.');
  }

  const matches = await fetchTournamentTeamBracketMatches({ runId: run.id, userId });
  const completionCheck = isTeamBracketRunCompletable({ run, matches });
  if (!completionCheck.canFinalize) {
    throw new Error(completionCheck.reason || 'Team run is not ready for finalization.');
  }

  const champion = resolveTeamRunChampion({ run, matches });
  if (!champion?.champion_name) {
    throw new Error('Champion team cannot be resolved from final match.');
  }

  const finalizedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from('tournament_team_bracket_runs')
    .update({
      status: RUN_STATUS.COMPLETED,
      champion_name: champion.champion_name,
      champion_seed_number: champion.champion_seed_number,
      champion_snapshot_ref: champion.champion_snapshot_ref,
      final_match_id: champion.final_match_id,
      completed_at: finalizedAt,
    })
    .eq('id', run.id)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .select(tournamentTeamBracketRunSelectFields)
    .single();

  if (error) throw error;

  await updateTournamentStageStatus({
    stageId: run.stage_id,
    userId,
    status: TOURNAMENT_STAGE_STATUS.COMPLETED,
  });

  try {
    await syncTournamentStatusFromRunTransition({
      tournamentId,
      userId,
      runStatus: RUN_STATUS.COMPLETED,
      fallbackTournamentStatus: tournament?.status,
    });
  } catch (syncError) {
    logTournamentStatusSyncWarning({
      tournamentId,
      userId,
      source: 'finalize_team_run',
      runStatus: RUN_STATUS.COMPLETED,
      nextStatus: 'completed',
      error: syncError,
    });
  }

  return data;
};

export const prepareTournamentBracketSnapshot = async ({
  tournamentId,
  userId,
  tournament,
  forceReprepare = false,
}) => {
  const participants = await fetchTournamentParticipants({ tournamentId, userId });
  const readiness = validateBracketPreparationReadiness({ tournament, participants });

  if (!readiness.supportedBracket) {
    throw new Error('Bracket draft preview currently supports Single Elimination only.');
  }

  if (!readiness.canPrepare) {
    throw new Error(readiness.message || 'Bracket input is not ready.');
  }

  const existingSnapshot = await fetchLatestTournamentBracketSnapshot({ tournamentId, userId });
  if (existingSnapshot?.id && existingSnapshot.snapshot_status === 'prepared' && !forceReprepare) {
    throw new Error('Prepared snapshot already exists. Confirm to create a new snapshot.');
  }

  if (existingSnapshot?.id && existingSnapshot.snapshot_status === 'prepared') {
    const { error: archiveError } = await supabase
      .from('tournament_bracket_snapshots')
      .update({ snapshot_status: 'archived' })
      .eq('tournament_id', tournamentId)
      .eq('user_id', userId)
      .eq('snapshot_status', 'prepared');
    if (archiveError) throw archiveError;
  }

  const snapshotData = buildBracketInputSnapshot({ tournament, participants });
  const preparedPayload = {
    tournament_id: tournamentId,
    user_id: userId,
    bracket_type: String(tournament?.bracket_type || 'single_elimination'),
    snapshot_status: 'prepared',
    participant_count: Number(snapshotData?.readiness?.active_count || 0),
    seeded_count: Number(snapshotData?.readiness?.seeded_count || 0),
    snapshot_json: snapshotData,
  };

  const { data, error } = await supabase
    .from('tournament_bracket_snapshots')
    .insert(preparedPayload)
    .select(`
      id,
      tournament_id,
      user_id,
      bracket_type,
      snapshot_status,
      participant_count,
      seeded_count,
      snapshot_json,
      created_at,
      updated_at
    `)
    .single();

  if (error) throw error;
  return data;
};

const createBracketRunFromPreparedSnapshot = async ({
  tournamentId,
  userId,
  snapshot,
  auditContext = {},
}) => {
  const skeleton = generateSingleEliminationMatchSkeleton(snapshot);

  const { data: createdRun, error: createRunError } = await supabase
    .from('tournament_bracket_runs')
    .insert({
      tournament_id: tournamentId,
      user_id: userId,
      snapshot_id: snapshot.id,
      bracket_type: snapshot.bracket_type,
      status: RUN_STATUS.PREPARED,
      total_rounds: skeleton.total_rounds,
      participant_count: skeleton.participant_count,
    })
    .select(`
      id,
      tournament_id,
      user_id,
      snapshot_id,
      bracket_type,
      status,
      total_rounds,
      participant_count,
      created_at,
      updated_at
    `)
    .single();
  if (createRunError) throw createRunError;

  const matchRows = skeleton.matches.map((match) => ({
    run_id: createdRun.id,
    tournament_id: tournamentId,
    user_id: userId,
    round_index: match.round_index,
    match_index: match.match_index,
    bracket_side: null,
    source_snapshot_id: snapshot.id,
    seed_a: match.seed_a,
    seed_b: match.seed_b,
    participant_a_name: match.participant_a_name,
    participant_b_name: match.participant_b_name,
    participant_a_snapshot_ref: match.participant_a_snapshot_ref,
    participant_b_snapshot_ref: match.participant_b_snapshot_ref,
    match_status: match.match_status,
  }));

  const { data: insertedMatches, error: insertMatchesError } = await supabase
    .from('tournament_bracket_matches')
    .insert(matchRows)
    .select(`
      id,
      round_index,
      match_index
    `);
  if (insertMatchesError) throw insertMatchesError;

  const matchIdByPosition = new Map(
    (Array.isArray(insertedMatches) ? insertedMatches : []).map((match) => [
      `${match.round_index}:${match.match_index}`,
      match.id,
    ])
  );

  for (const match of skeleton.matches) {
    if (!match.next_round_index || !match.next_match_index) continue;
    const matchId = matchIdByPosition.get(`${match.round_index}:${match.match_index}`);
    const winnerTargetId = matchIdByPosition.get(`${match.next_round_index}:${match.next_match_index}`);
    if (!matchId || !winnerTargetId) continue;

    const { error: updateTargetError } = await supabase
      .from('tournament_bracket_matches')
      .update({ winner_slot_target_id: winnerTargetId })
      .eq('id', matchId)
      .eq('run_id', createdRun.id)
      .eq('user_id', userId);
    if (updateTargetError) throw updateTargetError;
  }

  await logRunAuditEvent({
    tournamentId,
    userId,
    runId: createdRun.id,
    snapshotId: snapshot.id,
    eventType: RUN_AUDIT_EVENT_TYPE.RUN_CREATED,
    eventNote: auditContext.runCreatedNote || 'Run created from prepared snapshot.',
    metadata: {
      bracket_type: snapshot.bracket_type,
      total_rounds: createdRun.total_rounds,
      participant_count: createdRun.participant_count,
      source: auditContext.source || 'run_generation',
      ...(auditContext.metadata || {}),
    },
  });

  try {
    await syncTournamentStatusFromRunTransition({
      tournamentId,
      userId,
      runStatus: createdRun?.status || RUN_STATUS.PREPARED,
    });
  } catch (syncError) {
    logTournamentStatusSyncWarning({
      tournamentId,
      userId,
      source: auditContext.source || 'run_generation',
      runStatus: createdRun?.status || RUN_STATUS.PREPARED,
      nextStatus: 'ongoing',
      error: syncError,
    });
  }

  return createdRun;
};

export const createBracketRunFromSnapshot = async ({
  tournamentId,
  userId,
  forceRegenerate = false,
  forceRebuild = false,
}) => {
  const snapshot = await fetchLatestTournamentBracketSnapshot({ tournamentId, userId });
  if (!snapshot?.id || snapshot.snapshot_status !== 'prepared') {
    throw new Error('Prepared snapshot not found. Prepare snapshot first.');
  }

  if (snapshot.bracket_type !== 'single_elimination') {
    throw new Error('Bracket run foundation currently supports Single Elimination only.');
  }

  const existingLatestRun = await fetchLatestTournamentBracketRun({ tournamentId, userId });
  if (existingLatestRun?.id && isRunFinalized(existingLatestRun)) {
    throw new Error('Run already finalized and locked. New rebuild is disabled for this tournament.');
  }

  if (existingLatestRun?.id && String(existingLatestRun.status || '') === RUN_STATUS.PREPARED) {
    const isSameSnapshot = existingLatestRun.snapshot_id === snapshot.id;
    if (isSameSnapshot && !forceRebuild) {
      return { run: existingLatestRun, reused: true };
    }

    if (!isSameSnapshot && !forceRegenerate && !forceRebuild) {
      throw new Error('Prepared bracket run already exists. Confirm to regenerate from latest snapshot.');
    }

    await archivePreparedRunRows({
      tournamentId,
      userId,
      note: 'Prepared run archived before generating replacement run.',
      metadata: {
        source: forceRebuild ? 'rebuild_run' : 'generate_run',
      },
    });
  }

  const run = await createBracketRunFromPreparedSnapshot({
    tournamentId,
    userId,
    snapshot,
    auditContext: {
      source: forceRebuild ? 'rebuild_run' : 'generate_run',
      runCreatedNote: forceRebuild
        ? 'Run created from prepared snapshot (rebuild flow).'
        : 'Run created from prepared snapshot.',
    },
  });

  return { run, reused: false };
};

export const rebuildBracketRunFromPreparedSnapshot = async ({
  tournamentId,
  userId,
}) => {
  const result = await createBracketRunFromSnapshot({
    tournamentId,
    userId,
    forceRegenerate: true,
    forceRebuild: true,
  });

  if (result?.run?.id) {
    await logRunAuditEvent({
      tournamentId,
      userId,
      runId: result.run.id,
      snapshotId: result.run.snapshot_id || null,
      eventType: RUN_AUDIT_EVENT_TYPE.RUN_REBUILT_FROM_SNAPSHOT,
      eventNote: 'Run rebuilt from latest prepared snapshot.',
      metadata: {
        source: 'rebuild_run',
      },
    });
  }

  return result;
};

export const canStartNewRunFromSnapshot = async ({
  tournamentId,
  userId,
}) => {
  const snapshot = await fetchLatestTournamentBracketSnapshot({ tournamentId, userId });
  if (!snapshot?.id || snapshot.snapshot_status !== 'prepared') {
    return {
      canStart: false,
      reason: 'Prepared snapshot not found. Prepare snapshot first.',
      snapshot: null,
      currentRun: null,
      willArchivePreparedRun: false,
    };
  }

  if (snapshot.bracket_type !== 'single_elimination') {
    return {
      canStart: false,
      reason: 'Start new run currently supports Single Elimination only.',
      snapshot,
      currentRun: null,
      willArchivePreparedRun: false,
    };
  }

  const currentRun = await fetchLatestTournamentBracketRun({ tournamentId, userId });
  const currentStatus = String(currentRun?.status || '').trim();

  if (currentRun?.id && currentStatus === RUN_STATUS.DRAFT) {
    return {
      canStart: false,
      reason: 'Current run is still draft. Complete setup first before starting a fresh run.',
      snapshot,
      currentRun,
      willArchivePreparedRun: false,
    };
  }

  if (currentRun?.id && currentStatus === RUN_STATUS.PREPARED) {
    return {
      canStart: true,
      reason: 'Current prepared run will be archived before starting the new run.',
      snapshot,
      currentRun,
      willArchivePreparedRun: true,
    };
  }

  return {
    canStart: true,
    reason: '',
    snapshot,
    currentRun: currentRun || null,
    willArchivePreparedRun: false,
  };
};

export const startNewRunFromPreparedSnapshot = async ({
  tournamentId,
  userId,
}) => {
  const eligibility = await canStartNewRunFromSnapshot({ tournamentId, userId });
  if (!eligibility.canStart) {
    throw new Error(eligibility.reason || 'Cannot start new run from snapshot.');
  }

  if (eligibility.willArchivePreparedRun) {
    await archivePreparedRunRows({
      tournamentId,
      userId,
      note: 'Prepared run archived before starting a new run.',
      metadata: {
        source: 'start_new_run',
      },
    });
  }

  const run = await createBracketRunFromPreparedSnapshot({
    tournamentId,
    userId,
    snapshot: eligibility.snapshot,
    auditContext: {
      source: 'start_new_run',
      runCreatedNote: 'Run created from prepared snapshot (start new run flow).',
      metadata: {
        previous_run_id: eligibility.currentRun?.id || null,
        previous_run_status: eligibility.currentRun?.status || null,
      },
    },
  });

  await logRunAuditEvent({
    tournamentId,
    userId,
    runId: run.id,
    snapshotId: eligibility.snapshot.id,
    eventType: RUN_AUDIT_EVENT_TYPE.NEW_RUN_STARTED_FROM_SNAPSHOT,
    eventNote: 'New run started from prepared snapshot.',
    metadata: {
      previous_run_id: eligibility.currentRun?.id || null,
      previous_run_status: eligibility.currentRun?.status || null,
      source: 'start_new_run',
    },
  });

  return {
    run,
    started: true,
    previousRunId: eligibility.currentRun?.id || null,
    previousRunStatus: eligibility.currentRun?.status || null,
  };
};

const getMatchNotReadyMessage = (matchStatus) => {
  const normalized = String(matchStatus || '').trim();
  if (normalized === MATCH_STATUS.LOCKED) {
    return 'Match is locked for a future round.';
  }
  if (normalized === MATCH_STATUS.PENDING) {
    return 'Match is not ready. Participant slots are incomplete.';
  }
  return 'Match is not eligible for winner assignment.';
};

const getTargetSlotFields = (targetSlot) => (
  targetSlot === 'A'
    ? {
      nameField: 'participant_a_name',
      seedField: 'seed_a',
      refField: 'participant_a_snapshot_ref',
    }
    : {
      nameField: 'participant_b_name',
      seedField: 'seed_b',
      refField: 'participant_b_snapshot_ref',
    }
);

const fetchEditableBracketRunOrThrow = async ({
  runId,
  tournamentId,
  userId,
}) => {
  const { data: run, error: runError } = await supabase
    .from('tournament_bracket_runs')
    .select(`
      id,
      tournament_id,
      user_id,
      snapshot_id,
      bracket_type,
      status,
      total_rounds
    `)
    .eq('id', runId)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .single();
  if (runError) throw runError;

  if (!run?.id) {
    throw new Error('Bracket run not found.');
  }

  if (run.bracket_type !== 'single_elimination') {
    throw new Error('Bracket progression currently supports Single Elimination only.');
  }

  if (!isRunEditable(run)) {
    throw new Error('Bracket run is not in an editable state.');
  }

  return run;
};

const getResetBlockedMessage = ({
  hasCurrentWinner,
  slotExistingName,
  currentWinnerName,
  targetMatch,
}) => {
  if (!hasCurrentWinner) {
    return 'Match has no winner result to reopen.';
  }

  if (!targetMatch) {
    return '';
  }

  if (!slotExistingName && isDownstreamLockedForCorrection(targetMatch)) {
    return 'Downstream match already depends on this progression. Rebuild bracket from snapshot.';
  }

  if (slotExistingName && slotExistingName !== currentWinnerName) {
    return 'Downstream slot no longer matches this winner. Rebuild bracket from snapshot.';
  }

  if (slotExistingName === currentWinnerName && isDownstreamLockedForCorrection(targetMatch)) {
    return 'Cannot reopen match because downstream match already has confirmed progression.';
  }

  return '';
};

export const assignTournamentMatchWinner = async ({
  runId,
  tournamentId,
  userId,
  matchId,
  selectedSide,
  scoreA,
  scoreB,
  matchFormat,
}) => {
  const run = await fetchEditableBracketRunOrThrow({ runId, tournamentId, userId });

  const matches = await fetchBracketRunMatches({ runId: run.id, userId });
  const currentMatch = matches.find((match) => match.id === matchId);
  if (!currentMatch) {
    throw new Error('Match not found in current run.');
  }

  if (!canAssignWinner(currentMatch)) {
    throw new Error(getMatchNotReadyMessage(currentMatch.match_status));
  }

  const normalizedMatchFormat = normalizeMatchFormat(matchFormat);
  const normalizedSelectedSide = String(selectedSide || '').trim().toUpperCase();
  const hasScoreInput = (
    scoreA !== undefined
    || scoreB !== undefined
  );

  let winnerPayload = null;
  let nextScoreA = null;
  let nextScoreB = null;

  if (normalizedSelectedSide === 'BYE') {
    winnerPayload = resolveMatchWinnerPayload(currentMatch, 'BYE');
  } else if (hasScoreInput) {
    const scoreResolution = resolveWinnerFromScore({
      match: currentMatch,
      matchFormat: normalizedMatchFormat,
      scoreA,
      scoreB,
    });
    winnerPayload = scoreResolution.winnerPayload;
    nextScoreA = scoreResolution.normalizedScoreA;
    nextScoreB = scoreResolution.normalizedScoreB;
  } else {
    if (!isManualWinnerAllowed(normalizedMatchFormat)) {
      throw new Error('Score input is required for BO3/BO5 matches.');
    }
    winnerPayload = resolveMatchWinnerPayload(currentMatch, normalizedSelectedSide);
    if (winnerPayload.winner_source_slot === 'A') {
      nextScoreA = 1;
      nextScoreB = 0;
    } else if (winnerPayload.winner_source_slot === 'B') {
      nextScoreA = 0;
      nextScoreB = 1;
    }
  }

  const oldWinnerName = String(currentMatch.winner_participant_name || '').trim();
  const oldScoreA = Number.isInteger(currentMatch.score_a) ? currentMatch.score_a : null;
  const oldScoreB = Number.isInteger(currentMatch.score_b) ? currentMatch.score_b : null;
  const nextWinnerName = String(winnerPayload.winner_participant_name || '').trim();

  if (
    oldWinnerName
    && oldWinnerName === nextWinnerName
    && oldScoreA === nextScoreA
    && oldScoreB === nextScoreB
  ) {
    return {
      updated: false,
      reused: true,
      matchId: currentMatch.id,
      winner: winnerPayload,
      score: { scoreA: oldScoreA, scoreB: oldScoreB },
    };
  }

  let targetMatch = null;
  let targetSlot = null;
  let targetUpdatePayload = null;
  let previousTargetPayload = null;

  if (currentMatch.winner_slot_target_id) {
    targetMatch = matches.find((match) => match.id === currentMatch.winner_slot_target_id);
    if (!targetMatch) {
      throw new Error('Next round match target is missing. Regenerate bracket structure.');
    }

    targetSlot = getPropagationTargetSlot(currentMatch.match_index);
    const { nameField, seedField, refField } = getTargetSlotFields(targetSlot);
    const slotExistingName = String(targetMatch?.[nameField] || '').trim();

    if (
      isDownstreamLockedForCorrection(targetMatch)
      && slotExistingName !== nextWinnerName
    ) {
      throw new Error('Cannot assign winner because next-round progression already depends on this match.');
    }

    const overwriteDecision = canOverwriteDownstreamSlot({
      targetMatch,
      targetSlot,
      oldWinnerName,
      newWinnerName: winnerPayload.winner_participant_name,
    });

    if (!overwriteDecision.canOverwrite) {
      throw new Error(overwriteDecision.reason || 'Downstream slot is not safe to overwrite.');
    }

    previousTargetPayload = {
      [nameField]: targetMatch[nameField],
      [seedField]: targetMatch[seedField],
      [refField]: targetMatch[refField],
      match_status: targetMatch.match_status,
    };

    const candidateTarget = {
      ...targetMatch,
      [nameField]: winnerPayload.winner_participant_name,
      [seedField]: winnerPayload.winner_seed_number,
      [refField]: winnerPayload.winner_snapshot_ref,
    };

    targetUpdatePayload = {
      [nameField]: winnerPayload.winner_participant_name,
      [seedField]: winnerPayload.winner_seed_number,
      [refField]: winnerPayload.winner_snapshot_ref,
      match_status: resolveMatchStatus(candidateTarget),
    };

    const { error: updateTargetError } = await supabase
      .from('tournament_bracket_matches')
      .update(targetUpdatePayload)
      .eq('id', targetMatch.id)
      .eq('run_id', run.id)
      .eq('tournament_id', tournamentId)
      .eq('user_id', userId);

    if (updateTargetError) {
      throw updateTargetError;
    }
  }

  const currentMatchUpdatePayload = {
    score_a: Number.isInteger(nextScoreA) ? nextScoreA : null,
    score_b: Number.isInteger(nextScoreB) ? nextScoreB : null,
    winner_participant_name: winnerPayload.winner_participant_name,
    winner_seed_number: winnerPayload.winner_seed_number,
    winner_source_slot: winnerPayload.winner_source_slot,
    winner_snapshot_ref: winnerPayload.winner_snapshot_ref,
    completed_at: new Date().toISOString(),
    match_status: MATCH_STATUS.COMPLETED,
  };

  const { error: updateCurrentError } = await supabase
    .from('tournament_bracket_matches')
    .update(currentMatchUpdatePayload)
    .eq('id', currentMatch.id)
    .eq('run_id', run.id)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId);

  if (updateCurrentError) {
    if (targetMatch?.id && targetUpdatePayload && previousTargetPayload) {
      await supabase
        .from('tournament_bracket_matches')
        .update(previousTargetPayload)
        .eq('id', targetMatch.id)
        .eq('run_id', run.id)
        .eq('tournament_id', tournamentId)
        .eq('user_id', userId);
    }
    throw updateCurrentError;
  }

  return {
    updated: true,
    reused: false,
    matchId: currentMatch.id,
    winner: winnerPayload,
    score: {
      scoreA: currentMatchUpdatePayload.score_a,
      scoreB: currentMatchUpdatePayload.score_b,
    },
    propagated: Boolean(targetMatch?.id),
    targetMatchId: targetMatch?.id || null,
    targetSlot,
  };
};

export const resetTournamentMatchResult = async ({
  runId,
  tournamentId,
  userId,
  matchId,
}) => {
  const run = await fetchEditableBracketRunOrThrow({ runId, tournamentId, userId });

  const matches = await fetchBracketRunMatches({ runId: run.id, userId });
  const currentMatch = matches.find((match) => match.id === matchId);
  if (!currentMatch) {
    throw new Error('Match not found in current run.');
  }

  if (!canResetMatch(currentMatch)) {
    throw new Error('Only completed matches can be reopened.');
  }

  const currentWinnerName = String(currentMatch.winner_participant_name || '').trim();
  const hasCurrentWinner = currentWinnerName.length > 0;

  let targetMatch = null;
  let targetSlot = null;
  let targetUpdatePayload = null;
  let previousTargetPayload = null;

  if (currentMatch.winner_slot_target_id) {
    targetMatch = matches.find((match) => match.id === currentMatch.winner_slot_target_id);
    if (!targetMatch) {
      throw new Error('Downstream match target is missing. Rebuild bracket from snapshot.');
    }

    targetSlot = getPropagationTargetSlot(currentMatch.match_index);
    const { nameField, seedField, refField } = getTargetSlotFields(targetSlot);
    const slotExistingName = String(targetMatch?.[nameField] || '').trim();
    const blockedMessage = getResetBlockedMessage({
      hasCurrentWinner,
      slotExistingName,
      currentWinnerName,
      targetMatch,
    });
    if (blockedMessage) {
      throw new Error(blockedMessage);
    }

    if (slotExistingName === currentWinnerName) {
      previousTargetPayload = {
        [nameField]: targetMatch[nameField],
        [seedField]: targetMatch[seedField],
        [refField]: targetMatch[refField],
        match_status: targetMatch.match_status,
      };

      const candidateTarget = {
        ...targetMatch,
        [nameField]: null,
        [seedField]: null,
        [refField]: null,
      };

      targetUpdatePayload = {
        [nameField]: null,
        [seedField]: null,
        [refField]: null,
        match_status: resolveMatchStatus(candidateTarget),
      };

      const { error: updateTargetError } = await supabase
        .from('tournament_bracket_matches')
        .update(targetUpdatePayload)
        .eq('id', targetMatch.id)
        .eq('run_id', run.id)
        .eq('tournament_id', tournamentId)
        .eq('user_id', userId);
      if (updateTargetError) throw updateTargetError;
    }
  }

  const currentResetPayload = buildResetMatchPayload(currentMatch);

  const { error: updateCurrentError } = await supabase
    .from('tournament_bracket_matches')
    .update(currentResetPayload)
    .eq('id', currentMatch.id)
    .eq('run_id', run.id)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId);

  if (updateCurrentError) {
    if (targetMatch?.id && targetUpdatePayload && previousTargetPayload) {
      await supabase
        .from('tournament_bracket_matches')
        .update(previousTargetPayload)
        .eq('id', targetMatch.id)
        .eq('run_id', run.id)
        .eq('tournament_id', tournamentId)
        .eq('user_id', userId);
    }
    throw updateCurrentError;
  }

  return {
    updated: true,
    matchId: currentMatch.id,
    reopened: true,
    clearedDownstream: Boolean(targetUpdatePayload),
    targetMatchId: targetMatch?.id || null,
    targetSlot,
  };
};

export const fetchTournamentRunCompletionSummary = async ({
  tournamentId,
  userId,
}) => {
  const run = await fetchLatestTournamentBracketRun({ tournamentId, userId });
  const participants = await fetchTournamentParticipants({ tournamentId, userId });

  if (!run?.id) {
    return {
      run: null,
      summary: getRunCompletionSummary({
        run: null,
        matches: [],
        participants,
      }),
    };
  }

  const matches = await fetchBracketRunMatches({ runId: run.id, userId });
  return {
    run,
    summary: getRunCompletionSummary({
      run,
      matches,
      participants,
    }),
  };
};

export const finalizeTournamentBracketRun = async ({
  runId,
  tournamentId,
  userId,
}) => {
  const run = await fetchEditableBracketRunOrThrow({ runId, tournamentId, userId });
  if (!canTransitionRunStatus(run.status, RUN_STATUS.COMPLETED)) {
    throw new Error('Run status is not eligible for completion.');
  }
  const matches = await fetchBracketRunMatches({ runId: run.id, userId });
  const completionCheck = isBracketRunCompletable({ run, matches });
  if (!completionCheck.canFinalize) {
    throw new Error(completionCheck.reason || 'Run is not ready for finalization.');
  }

  const champion = resolveRunChampion({ run, matches });
  if (!champion?.champion_name) {
    throw new Error('Champion cannot be resolved from final match.');
  }

  const finalizedAt = new Date().toISOString();
  const finalizePayload = {
    status: RUN_STATUS.COMPLETED,
    champion_name: champion.champion_name,
    champion_seed_number: champion.champion_seed_number,
    champion_snapshot_ref: champion.champion_snapshot_ref,
    final_match_id: champion.final_match_id,
    completed_at: finalizedAt,
  };

  const { data, error } = await supabase
    .from('tournament_bracket_runs')
    .update(finalizePayload)
    .eq('id', run.id)
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .select(`
      id,
      tournament_id,
      user_id,
      snapshot_id,
      bracket_type,
      status,
      total_rounds,
      participant_count,
      champion_name,
      champion_seed_number,
      champion_snapshot_ref,
      final_match_id,
      completed_at,
      created_at,
      updated_at
    `)
    .single();

  if (error) throw error;

  await logRunAuditEvent({
    tournamentId,
    userId,
    runId: data.id,
    snapshotId: data.snapshot_id || null,
    eventType: RUN_AUDIT_EVENT_TYPE.RUN_COMPLETED,
    eventNote: 'Run finalized and locked.',
    metadata: {
      champion_name: data.champion_name || null,
      champion_seed_number: data.champion_seed_number ?? null,
      completed_at: data.completed_at || finalizedAt,
      source: 'finalize_run',
    },
  });

  try {
    await syncTournamentStatusFromRunTransition({
      tournamentId,
      userId,
      runStatus: RUN_STATUS.COMPLETED,
    });
  } catch (syncError) {
    logTournamentStatusSyncWarning({
      tournamentId,
      userId,
      source: 'finalize_run',
      runStatus: RUN_STATUS.COMPLETED,
      nextStatus: 'completed',
      error: syncError,
    });
  }

  const { data: finalizedParticipants, error: finalizedParticipantsError } = await supabase
    .from('tournament_participants')
    .select('profile_id')
    .eq('tournament_id', tournamentId)
    .eq('user_id', userId)
    .not('profile_id', 'is', null);

  if (finalizedParticipantsError) throw finalizedParticipantsError;

  const finalizedProfileIds = Array.from(
    new Set((finalizedParticipants || []).map((row) => row?.profile_id).filter(Boolean))
  );

  if (finalizedProfileIds.length > 0) {
    try {
      await syncParticipantProfileGamifyState({
        userId,
        profileIds: finalizedProfileIds,
        sourceTournamentId: tournamentId,
        sourceRunId: data.id,
      });
    } catch (syncError) {
      logParticipantGamifySyncWarning({
        userId,
        profileIds: finalizedProfileIds,
        source: 'finalize_tournament_bracket_run',
        error: syncError,
      });
    }
  }

  return data;
};

export const deleteTournamentParticipant = async ({
  participantId,
  userId,
}) => {
  const { data: currentParticipant, error: currentParticipantError } = await supabase
    .from('tournament_participants')
    .select('id, tournament_id, profile_id')
    .eq('id', participantId)
    .eq('user_id', userId)
    .maybeSingle();

  if (currentParticipantError) throw currentParticipantError;

  const { error } = await supabase
    .from('tournament_participants')
    .delete()
    .eq('id', participantId)
    .eq('user_id', userId);

  if (error) throw error;

  if (currentParticipant?.profile_id) {
    try {
      await syncParticipantProfileGamifyState({
        userId,
        profileIds: [currentParticipant.profile_id],
        sourceTournamentId: currentParticipant.tournament_id || null,
      });
    } catch (syncError) {
      logParticipantGamifySyncWarning({
        userId,
        profileIds: [currentParticipant.profile_id],
        source: 'delete_tournament_participant',
        error: syncError,
      });
    }
  }

  return true;
};
