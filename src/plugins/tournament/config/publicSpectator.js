import { buildGroupQualificationPreview, calculateGroupStageStandings, validateGroupQualificationReadiness } from '@/plugins/tournament/config/groupStandings';
import { normalizeTournamentGroupStageSettings } from '@/plugins/tournament/config/groupStage';
import { getRunCompletionSummary } from '@/plugins/tournament/config/runCompletion';
import { TOURNAMENT_STAGE_TYPE } from '@/plugins/tournament/config/tournamentStages';

const hasText = (value) => String(value || '').trim().length > 0;

const normalizeStage = (stage) => {
  if (!stage || typeof stage !== 'object') return null;
  return {
    id: stage.id || null,
    stage_order: Number(stage.stage_order || 0),
    stage_type: String(stage.stage_type || '').trim().toLowerCase(),
    name: stage.name || 'Stage',
    status: String(stage.status || 'draft').trim().toLowerCase(),
    settings_json: stage.settings_json && typeof stage.settings_json === 'object' ? stage.settings_json : {},
    created_at: stage.created_at || null,
    updated_at: stage.updated_at || null,
  };
};

const normalizeGroupPool = (pool) => ({
  id: pool?.id || null,
  pool_name: pool?.pool_name || 'Group',
  pool_order: Number(pool?.pool_order || 0),
  settings_json: pool?.settings_json && typeof pool.settings_json === 'object' ? pool.settings_json : {},
  created_at: pool?.created_at || null,
  updated_at: pool?.updated_at || null,
});

const normalizeGroupPoolMember = (member) => ({
  id: member?.id || null,
  pool_id: member?.pool_id || null,
  participant_id: member?.participant_id || null,
  seed_number: Number.isFinite(Number(member?.seed_number)) ? Number(member.seed_number) : null,
  display_name: hasText(member?.display_name) ? String(member.display_name).trim() : 'TBD',
  created_at: member?.created_at || null,
  updated_at: member?.updated_at || null,
});

const normalizeGroupMatch = (match) => ({
  id: match?.id || null,
  pool_id: match?.pool_id || null,
  round_index: Number(match?.round_index || 0),
  match_index: Number(match?.match_index || 0),
  participant_a_id: match?.participant_a_id || null,
  participant_b_id: match?.participant_b_id || null,
  score_a: Number.isFinite(Number(match?.score_a)) ? Number(match.score_a) : null,
  score_b: Number.isFinite(Number(match?.score_b)) ? Number(match.score_b) : null,
  winner_participant_id: match?.winner_participant_id || null,
  match_status: String(match?.match_status || 'pending').trim().toLowerCase(),
  completed_at: match?.completed_at || null,
  created_at: match?.created_at || null,
  updated_at: match?.updated_at || null,
});

const toNormalizedMatch = (match) => ({
  round_index: Number(match?.round_index || 0),
  match_index: Number(match?.match_index || 0),
  seed_a: Number.isInteger(match?.seed_a) ? match.seed_a : null,
  seed_b: Number.isInteger(match?.seed_b) ? match.seed_b : null,
  participant_a_name: hasText(match?.participant_a_name) ? String(match.participant_a_name).trim() : null,
  participant_b_name: hasText(match?.participant_b_name) ? String(match.participant_b_name).trim() : null,
  match_status: String(match?.match_status || 'pending').trim().toLowerCase(),
  score_a: Number.isInteger(match?.score_a) ? match.score_a : null,
  score_b: Number.isInteger(match?.score_b) ? match.score_b : null,
  winner_participant_name: hasText(match?.winner_participant_name) ? String(match.winner_participant_name).trim() : null,
  winner_seed_number: Number.isInteger(match?.winner_seed_number) ? match.winner_seed_number : null,
  winner_source_slot: hasText(match?.winner_source_slot) ? String(match.winner_source_slot).trim().toUpperCase() : null,
  completed_at: match?.completed_at || null,
});

const toNormalizedRun = (run) => {
  if (!run || typeof run !== 'object') return null;
  return {
    ...run,
    id: run.id || '__public_run__',
    status: String(run.status || '').trim().toLowerCase(),
    total_rounds: Number(run.total_rounds || 0),
    participant_count: Number(run.participant_count || 0),
    created_at: run.created_at || null,
    updated_at: run.updated_at || null,
    completed_at: run.completed_at || null,
  };
};

const runPriorityWeight = (run) => {
  const status = String(run?.status || '').trim().toLowerCase();
  if (status === 'prepared' || status === 'draft') return 0;
  if (status === 'completed') return 1;
  return 2;
};

export const resolvePublicDisplayRun = (runs = []) => {
  const safeRuns = (Array.isArray(runs) ? runs : [])
    .map(toNormalizedRun)
    .filter(Boolean);

  if (safeRuns.length === 0) return null;

  return safeRuns
    .slice()
    .sort((left, right) => {
      const statusWeightDiff = runPriorityWeight(left) - runPriorityWeight(right);
      if (statusWeightDiff !== 0) return statusWeightDiff;
      const leftUpdated = new Date(left.updated_at || left.created_at || 0).getTime();
      const rightUpdated = new Date(right.updated_at || right.created_at || 0).getTime();
      return rightUpdated - leftUpdated;
    })[0];
};

export const groupPublicMatchesByRound = (matches = []) => {
  const grouped = new Map();
  for (const match of Array.isArray(matches) ? matches : []) {
    const roundIndex = Number(match?.round_index || 0);
    if (!Number.isFinite(roundIndex) || roundIndex < 1) continue;
    if (!grouped.has(roundIndex)) grouped.set(roundIndex, []);
    grouped.get(roundIndex).push(match);
  }

  return Array.from(grouped.entries())
    .sort(([leftRound], [rightRound]) => leftRound - rightRound)
    .map(([roundIndex, roundMatches]) => ({
      roundIndex,
      matches: roundMatches.sort((left, right) => Number(left.match_index || 0) - Number(right.match_index || 0)),
    }));
};

const normalizePublicGroupStage = ({
  tournament,
  groupStagePayload,
}) => {
  if (!groupStagePayload?.stage) return null;

  const stage = normalizeStage(groupStagePayload.stage);
  const pools = (Array.isArray(groupStagePayload.pools) ? groupStagePayload.pools : []).map(normalizeGroupPool);
  const poolMembers = (Array.isArray(groupStagePayload.pool_members) ? groupStagePayload.pool_members : []).map(normalizeGroupPoolMember);
  const matches = (Array.isArray(groupStagePayload.matches) ? groupStagePayload.matches : []).map(normalizeGroupMatch);

  const participants = poolMembers.map((member) => ({
    id: member.participant_id,
    display_name: member.display_name,
    registration_status: 'registered',
    seed_number: member.seed_number,
    created_at: member.created_at,
  }));
  const settings = normalizeTournamentGroupStageSettings({
    group_stage: tournament?.group_stage_settings || {},
  }, {
    max_players: tournament?.max_players,
    round_time_minutes: tournament?.round_time_minutes,
  });
  const standings = calculateGroupStageStandings({
    pools,
    poolMembers,
    matches,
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

  return {
    stage,
    pools,
    poolMembers,
    matches,
    settings,
    standings,
    qualifiers,
    readiness,
  };
};

const getDefaultPublicStageKey = ({
  groupStage,
  displayRun,
}) => {
  if (displayRun?.id) return TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION;
  if (groupStage?.stage?.id) return TOURNAMENT_STAGE_TYPE.GROUP_STAGE;
  return null;
};

export const getPublicDisplayStatus = ({
  tournament,
  run,
  groupStage,
}) => {
  const runStatus = String(run?.status || '').trim().toLowerCase();
  if (runStatus === 'completed') return 'completed';
  if (runStatus === 'prepared' || runStatus === 'draft') return 'ongoing';

  const groupStageStatus = String(groupStage?.stage?.status || '').trim().toLowerCase();
  if (groupStageStatus === 'ready' || groupStageStatus === 'ongoing' || groupStageStatus === 'completed' || groupStageStatus === 'draft') {
    const tournamentStatus = String(tournament?.status || '').trim().toLowerCase();
    return tournamentStatus === 'completed' ? 'completed' : 'ongoing';
  }

  const tournamentStatus = String(tournament?.status || '').trim().toLowerCase();
  if (tournamentStatus === 'completed') return 'completed';
  if (tournamentStatus === 'ongoing' || tournamentStatus === 'ready' || tournamentStatus === 'draft') return 'ongoing';
  return 'unavailable';
};

export const resolvePublicTournamentViewModel = (rawPayload, requestedCode) => {
  const payload = rawPayload && typeof rawPayload === 'object' ? rawPayload : null;
  const tournament = payload?.tournament && typeof payload.tournament === 'object'
    ? payload.tournament
    : null;

  if (!tournament) {
    return {
      found: false,
      requestedCode: String(requestedCode || '').trim(),
      tournament: null,
      stages: [],
      defaultStageKey: null,
      groupStage: null,
      displayRun: null,
      matches: [],
      groupedRounds: [],
      displayStatus: 'not_found',
      supportedBracket: false,
      summary: null,
    };
  }

  const stages = (Array.isArray(payload?.stages) ? payload.stages : [])
    .map(normalizeStage)
    .filter(Boolean)
    .sort((left, right) => Number(left.stage_order || 0) - Number(right.stage_order || 0));
  const groupStage = normalizePublicGroupStage({
    tournament,
    groupStagePayload: payload?.group_stage,
  });
  const candidateRuns = Array.isArray(payload?.runs)
    ? payload.runs
    : (payload?.display_run ? [payload.display_run] : []);
  const displayRun = resolvePublicDisplayRun(candidateRuns);
  const matches = (Array.isArray(payload?.matches) ? payload.matches : [])
    .map(toNormalizedMatch)
    .filter((match) => match.round_index > 0 && match.match_index > 0);
  const groupedRounds = groupPublicMatchesByRound(matches);
  const displayStatus = getPublicDisplayStatus({ tournament, run: displayRun, groupStage });
  const supportedBracket = String(displayRun?.bracket_type || tournament?.bracket_type || '').trim() === 'single_elimination';
  const summary = displayRun
    ? getRunCompletionSummary({
      run: displayRun,
      matches,
      participants: Array.from({ length: Math.max(Number(displayRun.participant_count || 0), 0) }).map(() => ({})),
    })
    : null;

  return {
    found: true,
    requestedCode: String(requestedCode || '').trim(),
    tournament,
    stages,
    defaultStageKey: getDefaultPublicStageKey({ groupStage, displayRun }),
    groupStage,
    displayRun,
    matches,
    groupedRounds,
    displayStatus,
    supportedBracket,
    summary,
  };
};
