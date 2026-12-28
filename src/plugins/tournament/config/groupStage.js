import { normalizeMatchFormat } from '@/plugins/tournament/config/matchScoring';

export const GROUP_STAGE_MATCH_STATUS = Object.freeze({
  DRAFT: 'draft',
  PENDING: 'pending',
  READY: 'ready',
  COMPLETED: 'completed',
  LOCKED: 'locked',
  CANCELLED: 'cancelled',
});

export const DEFAULT_GROUP_STAGE_SETTINGS = Object.freeze({
  pool_count: 2,
  qualifiers_per_group: 2,
  match_format: 'Best of 1',
  round_time_minutes: 20,
});

const toPositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return fallback;
};

export const normalizeTournamentGroupStageSettings = (settingsJson, tournament = null) => {
  const rawSettings = settingsJson?.group_stage || settingsJson?.groupStage || {};
  const recommendedPoolCount = tournament?.max_players >= 16 ? 4 : 2;

  return {
    pool_count: Math.max(2, toPositiveInt(rawSettings?.pool_count, recommendedPoolCount || DEFAULT_GROUP_STAGE_SETTINGS.pool_count)),
    qualifiers_per_group: Math.max(1, toPositiveInt(rawSettings?.qualifiers_per_group, DEFAULT_GROUP_STAGE_SETTINGS.qualifiers_per_group)),
    match_format: normalizeMatchFormat(rawSettings?.match_format || DEFAULT_GROUP_STAGE_SETTINGS.match_format),
    round_time_minutes: Math.max(1, toPositiveInt(rawSettings?.round_time_minutes, tournament?.round_time_minutes || DEFAULT_GROUP_STAGE_SETTINGS.round_time_minutes)),
  };
};

export const buildTournamentGroupPoolBlueprints = (poolCount) => {
  const safePoolCount = Math.max(2, toPositiveInt(poolCount, DEFAULT_GROUP_STAGE_SETTINGS.pool_count));
  return Array.from({ length: safePoolCount }, (_, index) => ({
    pool_order: index + 1,
    pool_name: `Group ${String.fromCharCode(65 + index)}`,
  }));
};

const compareParticipantsForGroupAssignment = (left, right) => {
  const leftSeed = Number.isFinite(Number(left?.seed_number)) ? Number(left.seed_number) : Number.MAX_SAFE_INTEGER;
  const rightSeed = Number.isFinite(Number(right?.seed_number)) ? Number(right.seed_number) : Number.MAX_SAFE_INTEGER;
  if (leftSeed !== rightSeed) return leftSeed - rightSeed;
  return new Date(left?.created_at || 0).getTime() - new Date(right?.created_at || 0).getTime();
};

export const getEligibleTournamentParticipantsForGroupStage = (participants = []) => (
  [...(Array.isArray(participants) ? participants : [])]
    .filter((participant) => String(participant?.registration_status || 'registered').trim().toLowerCase() !== 'dropped')
    .sort(compareParticipantsForGroupAssignment)
);

export const autoAssignParticipantsToPools = ({
  participants = [],
  pools = [],
}) => {
  const eligibleParticipants = getEligibleTournamentParticipantsForGroupStage(participants);
  const orderedPools = [...(Array.isArray(pools) ? pools : [])]
    .filter((pool) => pool?.id)
    .sort((left, right) => Number(left?.pool_order || 0) - Number(right?.pool_order || 0));

  if (orderedPools.length === 0 || eligibleParticipants.length === 0) return [];

  const assignments = [];

  eligibleParticipants.forEach((participant, participantIndex) => {
    const cycleIndex = Math.floor(participantIndex / orderedPools.length);
    const offset = participantIndex % orderedPools.length;
    const poolIndex = cycleIndex % 2 === 0
      ? offset
      : orderedPools.length - 1 - offset;
    const selectedPool = orderedPools[poolIndex];

    assignments.push({
      pool_id: selectedPool.id,
      participant_id: participant.id,
      seed_number: Number.isFinite(Number(participant?.seed_number)) ? Number(participant.seed_number) : null,
    });
  });

  return assignments;
};

const rotateRoundRobin = (participants) => {
  const fixed = participants[0];
  const rotating = participants.slice(1);
  const moved = rotating.pop();
  return [fixed, moved, ...rotating];
};

export const generateRoundRobinMatchesForPool = ({
  poolId,
  participantIds = [],
}) => {
  const seededParticipants = [...(Array.isArray(participantIds) ? participantIds : [])].filter(Boolean);
  if (seededParticipants.length < 2) return [];

  const workingList = [...seededParticipants];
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

      const participantAId = roundIndex % 2 === 0 ? away : home;
      const participantBId = roundIndex % 2 === 0 ? home : away;

      matches.push({
        pool_id: poolId,
        round_index: roundIndex,
        match_index: matches.length + 1,
        participant_a_id: participantAId,
        participant_b_id: participantBId,
      });
    }

    rounds.push(...matches);
    currentRound = rotateRoundRobin(currentRound);
  }

  return rounds;
};

export const generateRoundRobinMatchesForPools = ({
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
      const poolMembersList = (membersByPoolId.get(pool.id) || [])
        .sort((left, right) => {
          const leftSeed = Number.isFinite(Number(left?.seed_number)) ? Number(left.seed_number) : Number.MAX_SAFE_INTEGER;
          const rightSeed = Number.isFinite(Number(right?.seed_number)) ? Number(right.seed_number) : Number.MAX_SAFE_INTEGER;
          if (leftSeed !== rightSeed) return leftSeed - rightSeed;
          return new Date(left?.created_at || 0).getTime() - new Date(right?.created_at || 0).getTime();
        })
        .map((member) => member.participant_id)
        .filter(Boolean);

      return generateRoundRobinMatchesForPool({
        poolId: pool.id,
        participantIds: poolMembersList,
      });
    });
};
