import {
  GROUP_STAGE_MATCH_STATUS,
  buildTournamentGroupPoolBlueprints,
  normalizeTournamentGroupStageSettings,
} from '@/plugins/tournament/config/groupStage';

export { GROUP_STAGE_MATCH_STATUS as TEAM_GROUP_STAGE_MATCH_STATUS };

export const normalizeTournamentTeamGroupStageSettings = (settingsJson, tournament = null) => (
  normalizeTournamentGroupStageSettings(settingsJson, tournament)
);

export const buildTournamentTeamGroupPoolBlueprints = (poolCount) => (
  buildTournamentGroupPoolBlueprints(poolCount)
);

const compareTeamsForGroupAssignment = (left, right) => {
  const leftSeed = Number.isFinite(Number(left?.seed_number)) ? Number(left.seed_number) : Number.MAX_SAFE_INTEGER;
  const rightSeed = Number.isFinite(Number(right?.seed_number)) ? Number(right.seed_number) : Number.MAX_SAFE_INTEGER;
  if (leftSeed !== rightSeed) return leftSeed - rightSeed;
  return new Date(left?.created_at || 0).getTime() - new Date(right?.created_at || 0).getTime();
};

export const getEligibleTournamentTeamsForGroupStage = (teams = []) => (
  [...(Array.isArray(teams) ? teams : [])]
    .filter((team) => String(team?.status || '').trim().toLowerCase() === 'ready')
    .sort(compareTeamsForGroupAssignment)
);

export const autoAssignTeamsToPools = ({
  teams = [],
  pools = [],
}) => {
  const eligibleTeams = getEligibleTournamentTeamsForGroupStage(teams);
  const orderedPools = [...(Array.isArray(pools) ? pools : [])]
    .filter((pool) => pool?.id)
    .sort((left, right) => Number(left?.pool_order || 0) - Number(right?.pool_order || 0));

  if (orderedPools.length === 0 || eligibleTeams.length === 0) return [];

  return eligibleTeams.map((team, teamIndex) => {
    const cycleIndex = Math.floor(teamIndex / orderedPools.length);
    const offset = teamIndex % orderedPools.length;
    const poolIndex = cycleIndex % 2 === 0
      ? offset
      : orderedPools.length - 1 - offset;
    const selectedPool = orderedPools[poolIndex];

    return {
      pool_id: selectedPool.id,
      team_id: team.id,
      seed_number: Number.isFinite(Number(team?.seed_number)) ? Number(team.seed_number) : null,
    };
  });
};

const rotateRoundRobin = (teams) => {
  const fixed = teams[0];
  const rotating = teams.slice(1);
  const moved = rotating.pop();
  return [fixed, moved, ...rotating];
};

export const generateRoundRobinTeamMatchesForPool = ({
  poolId,
  teamIds = [],
}) => {
  const seededTeams = [...(Array.isArray(teamIds) ? teamIds : [])].filter(Boolean);
  if (seededTeams.length < 2) return [];

  const workingList = [...seededTeams];
  if (workingList.length % 2 !== 0) {
    workingList.push(null);
  }

  const rounds = [];
  let currentRound = [...workingList];
  const totalRounds = currentRound.length - 1;
  const halfSize = currentRound.length / 2;

  for (let roundIndex = 1; roundIndex <= totalRounds; roundIndex += 1) {
    const matches = [];

    for (let pairIndex = 0; pairIndex < halfSize; pairIndex += 1) {
      const home = currentRound[pairIndex];
      const away = currentRound[currentRound.length - 1 - pairIndex];
      if (!home || !away) continue;

      const teamAId = roundIndex % 2 === 0 ? away : home;
      const teamBId = roundIndex % 2 === 0 ? home : away;

      matches.push({
        pool_id: poolId,
        round_index: roundIndex,
        match_index: matches.length + 1,
        team_a_id: teamAId,
        team_b_id: teamBId,
      });
    }

    rounds.push(...matches);
    currentRound = rotateRoundRobin(currentRound);
  }

  return rounds;
};

export const generateRoundRobinTeamMatchesForPools = ({
  pools = [],
  poolMembers = [],
}) => {
  const membersByPoolId = new Map();
  (Array.isArray(poolMembers) ? poolMembers : []).forEach((member) => {
    const poolId = member?.pool_id;
    if (!poolId) return;
    if (!membersByPoolId.has(poolId)) {
      membersByPoolId.set(poolId, []);
    }
    membersByPoolId.get(poolId).push(member);
  });

  return [...(Array.isArray(pools) ? pools : [])]
    .sort((left, right) => Number(left?.pool_order || 0) - Number(right?.pool_order || 0))
    .flatMap((pool) => {
      const poolTeams = (membersByPoolId.get(pool.id) || [])
        .sort((left, right) => {
          const leftSeed = Number.isFinite(Number(left?.seed_number)) ? Number(left.seed_number) : Number.MAX_SAFE_INTEGER;
          const rightSeed = Number.isFinite(Number(right?.seed_number)) ? Number(right.seed_number) : Number.MAX_SAFE_INTEGER;
          if (leftSeed !== rightSeed) return leftSeed - rightSeed;
          return new Date(left?.created_at || 0).getTime() - new Date(right?.created_at || 0).getTime();
        })
        .map((member) => member.team_id)
        .filter(Boolean);

      return generateRoundRobinTeamMatchesForPool({
        poolId: pool.id,
        teamIds: poolTeams,
      });
    });
};
