import {
  TOURNAMENT_TEAM_ROSTER_SIZE,
  isTournamentTeamReady,
} from '@/plugins/tournament/config/tournamentTeams.js';

export const MIN_READY_TEAMS = 2;

const SUPPORTED_TEAM_BRACKET_TYPES = Object.freeze(['single_elimination']);

const isSupportedTeamBracketType = (bracketType) => (
  SUPPORTED_TEAM_BRACKET_TYPES.includes(String(bracketType || '').trim())
);

const toNextPowerOfTwo = (value) => {
  const normalized = Math.max(Number(value) || 0, 1);
  return 2 ** Math.ceil(Math.log2(normalized));
};

const buildSeedPlacementOrder = (bracketSize) => {
  if (bracketSize <= 1) return [1];
  const previous = buildSeedPlacementOrder(Math.floor(bracketSize / 2));
  const output = [];
  previous.forEach((seed) => {
    output.push(seed);
    output.push((bracketSize + 1) - seed);
  });
  return output;
};

const toTeamSnapshot = (team, derivedSeedNumber) => ({
  id: team.id,
  team_name: team.team_name,
  seed_number: derivedSeedNumber,
  manual_seed_number: Number.isFinite(Number(team?.seed_number)) ? Number(team.seed_number) : null,
  status: team.status,
  roster_count: Number(team?.roster_count || 0),
  roster: (Array.isArray(team?.roster) ? team.roster : []).map((member) => ({
    profile_id: member?.profile_id || null,
    ign: member?.profile?.ign || '',
    member_order: Number(member?.member_order || 0),
  })),
});

const buildSeededTeams = (teams = []) => {
  const readyTeams = (Array.isArray(teams) ? teams : [])
    .filter((team) => isTournamentTeamReady(team))
    .slice()
    .sort((left, right) => {
      const leftSeed = Number.isFinite(Number(left?.seed_number)) ? Number(left.seed_number) : Number.MAX_SAFE_INTEGER;
      const rightSeed = Number.isFinite(Number(right?.seed_number)) ? Number(right.seed_number) : Number.MAX_SAFE_INTEGER;
      if (leftSeed !== rightSeed) return leftSeed - rightSeed;
      return new Date(left?.created_at || 0).getTime() - new Date(right?.created_at || 0).getTime();
    });

  const usedSeeds = new Set(
    readyTeams
      .map((team) => (Number.isFinite(Number(team?.seed_number)) ? Number(team.seed_number) : null))
      .filter((seedNumber) => Number.isInteger(seedNumber) && seedNumber >= 1)
  );

  let nextDerivedSeed = 1;

  return readyTeams.map((team) => {
    const manualSeed = Number.isFinite(Number(team?.seed_number)) ? Number(team.seed_number) : null;
    if (Number.isInteger(manualSeed) && manualSeed >= 1) {
      return {
        ...team,
        derived_seed_number: manualSeed,
      };
    }

    while (usedSeeds.has(nextDerivedSeed)) {
      nextDerivedSeed += 1;
    }

    const assignedSeed = nextDerivedSeed;
    usedSeeds.add(assignedSeed);
    nextDerivedSeed += 1;

    return {
      ...team,
      derived_seed_number: assignedSeed,
    };
  }).sort((left, right) => left.derived_seed_number - right.derived_seed_number);
};

export const validateTournamentTeamBracketReadiness = ({ tournament, teams = [] }) => {
  const bracketType = String(tournament?.bracket_type || '').trim();
  const supportedBracket = isSupportedTeamBracketType(bracketType);
  const safeTeams = Array.isArray(teams) ? teams : [];
  const readyTeams = safeTeams.filter((team) => isTournamentTeamReady(team));
  const draftTeams = safeTeams.filter((team) => !isTournamentTeamReady(team));
  const autoSeedCount = readyTeams.filter((team) => !Number.isFinite(Number(team?.seed_number))).length;
  const invalidRosterTeams = readyTeams.filter((team) => Number(team?.roster_count || 0) !== TOURNAMENT_TEAM_ROSTER_SIZE);

  const errors = [];
  const warnings = [];

  if (!supportedBracket) {
    errors.push('Team bracket v1 currently supports Single Elimination only.');
  }

  if (readyTeams.length < MIN_READY_TEAMS) {
    errors.push(`Need at least ${MIN_READY_TEAMS} ready teams to generate team bracket.`);
  }

  if (draftTeams.length > 0) {
    errors.push('Finish all team rosters before preparing team bracket.');
  }

  if (invalidRosterTeams.length > 0) {
    errors.push(`Each team must have exactly ${TOURNAMENT_TEAM_ROSTER_SIZE} active players.`);
  }

  if (autoSeedCount > 0) {
    warnings.push(`${autoSeedCount} team(s) will use auto seed order based on current setup.`);
  }

  const canPrepare = errors.length === 0;
  const level = errors.length > 0 ? 'not_ready' : (warnings.length > 0 ? 'warning' : 'ready');

  let message = 'Team bracket input is ready to snapshot.';
  if (errors.length > 0) {
    message = errors[0];
  } else if (warnings.length > 0) {
    message = warnings[0];
  }

  return {
    level,
    canPrepare,
    message,
    supportedBracket,
    bracketType,
    teamCount: safeTeams.length,
    readyTeamCount: readyTeams.length,
    draftTeamCount: draftTeams.length,
    autoSeedCount,
    errors,
    warnings,
  };
};

const buildTeamSingleEliminationDraft = (seededTeams) => {
  const teamCount = seededTeams.length;
  const bracketSize = toNextPowerOfTwo(Math.max(teamCount, MIN_READY_TEAMS));
  const seedPlacement = buildSeedPlacementOrder(bracketSize);
  const seedLookup = new Map(
    seededTeams.map((team) => [team.derived_seed_number, team])
  );

  const firstRoundMatches = [];
  for (let index = 0; index < seedPlacement.length; index += 2) {
    const seedA = seedPlacement[index];
    const seedB = seedPlacement[index + 1];
    const teamA = seedLookup.get(seedA) || null;
    const teamB = seedLookup.get(seedB) || null;

    firstRoundMatches.push({
      match_index: (index / 2) + 1,
      round_index: 1,
      seed_a: seedA,
      seed_b: seedB,
      team_a: teamA ? toTeamSnapshot(teamA, seedA) : null,
      team_b: teamB ? toTeamSnapshot(teamB, seedB) : null,
      is_bye: !teamA || !teamB,
      bye_for_seed: !teamA ? seedB : (!teamB ? seedA : null),
    });
  }

  return {
    bracket_size: bracketSize,
    rounds_count: Math.log2(bracketSize),
    first_round_matches: firstRoundMatches,
  };
};

export const buildTournamentTeamBracketInputSnapshot = ({
  tournament,
  teams = [],
  stage = null,
}) => {
  const readiness = validateTournamentTeamBracketReadiness({ tournament, teams });
  if (!readiness.canPrepare) {
    throw new Error(readiness.message || 'Team bracket input is not ready.');
  }

  const seededTeams = buildSeededTeams(teams);
  const bracketDraft = buildTeamSingleEliminationDraft(seededTeams);

  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    tournament: {
      id: tournament.id,
      name: tournament.name,
      bracket_type: tournament.bracket_type,
      status: tournament.status,
      event_date: tournament.event_date,
      competition_mode: tournament.competition_mode || 'team',
    },
    stage: stage?.id ? {
      id: stage.id,
      name: stage.name,
      stage_order: stage.stage_order,
      stage_type: stage.stage_type,
      status: stage.status,
    } : null,
    readiness: {
      min_ready_teams: MIN_READY_TEAMS,
      ready_team_count: readiness.readyTeamCount,
      configured_team_count: readiness.teamCount,
      auto_seed_count: readiness.autoSeedCount,
    },
    teams: seededTeams.map((team) => toTeamSnapshot(team, team.derived_seed_number)),
    bracket_draft: bracketDraft,
  };
};
