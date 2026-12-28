export const GROUP_STAGE_SCORING = Object.freeze({
  WIN_POINTS: 3,
  LOSS_POINTS: 0,
});

const GROUP_STANDING_OVERRIDE_KEY = 'manual_standing_order';

const toTimestamp = (value) => {
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

const sortMembersBySeed = (left, right) => {
  const leftSeed = Number.isFinite(Number(left?.seed_number)) ? Number(left.seed_number) : Number.MAX_SAFE_INTEGER;
  const rightSeed = Number.isFinite(Number(right?.seed_number)) ? Number(right.seed_number) : Number.MAX_SAFE_INTEGER;
  if (leftSeed !== rightSeed) return leftSeed - rightSeed;
  return toTimestamp(left?.created_at) - toTimestamp(right?.created_at);
};

const sortPoolsByOrder = (left, right) => (
  Number(left?.pool_order || 0) - Number(right?.pool_order || 0)
);

const buildDirectWinnerLookup = (matches = []) => {
  const map = new Map();

  (Array.isArray(matches) ? matches : []).forEach((match) => {
    const participantAId = match?.participant_a_id;
    const participantBId = match?.participant_b_id;
    const winnerId = match?.winner_participant_id;
    if (!participantAId || !participantBId || !winnerId) return;

    const forwardKey = `${participantAId}:${participantBId}`;
    const reverseKey = `${participantBId}:${participantAId}`;
    map.set(forwardKey, winnerId);
    map.set(reverseKey, winnerId);
  });

  return map;
};

const compareStandingRows = ({
  left,
  right,
  directWinnerLookup,
}) => {
  const pointsDiff = Number(right?.points || 0) - Number(left?.points || 0);
  if (pointsDiff !== 0) return pointsDiff;

  const winsDiff = Number(right?.wins || 0) - Number(left?.wins || 0);
  if (winsDiff !== 0) return winsDiff;

  const scoreDiff = Number(right?.score_diff || 0) - Number(left?.score_diff || 0);
  if (scoreDiff !== 0) return scoreDiff;

  const headToHeadWinner = directWinnerLookup.get(`${left.participant_id}:${right.participant_id}`);
  if (headToHeadWinner === left.participant_id) return -1;
  if (headToHeadWinner === right.participant_id) return 1;

  const seedDiff = Number(left?.seed_number || Number.MAX_SAFE_INTEGER) - Number(right?.seed_number || Number.MAX_SAFE_INTEGER);
  if (seedDiff !== 0) return seedDiff;

  return String(left?.display_name || '').localeCompare(String(right?.display_name || ''));
};

const getManualStandingOrder = (pool) => {
  const rawOrder = pool?.settings_json?.[GROUP_STANDING_OVERRIDE_KEY];
  if (!Array.isArray(rawOrder)) return [];
  return rawOrder
    .map((value) => String(value || '').trim())
    .filter(Boolean);
};

const applyManualStandingOverride = ({
  pool,
  rows,
}) => {
  const manualOrder = getManualStandingOrder(pool);
  if (manualOrder.length === 0) {
    return {
      rows,
      manualOverrideActive: false,
      manualOverrideOrder: [],
    };
  }

  const rowMap = new Map(rows.map((row) => [String(row.participant_id), row]));
  const orderedRows = [];

  manualOrder.forEach((participantId) => {
    const row = rowMap.get(String(participantId));
    if (!row) return;
    orderedRows.push(row);
    rowMap.delete(String(participantId));
  });

  rows.forEach((row) => {
    if (!rowMap.has(String(row.participant_id))) return;
    orderedRows.push(row);
    rowMap.delete(String(row.participant_id));
  });

  return {
    rows: orderedRows.map((row, index) => ({
      ...row,
      rank: index + 1,
      manual_rank_override: manualOrder.includes(String(row.participant_id)),
    })),
    manualOverrideActive: true,
    manualOverrideOrder: manualOrder,
  };
};

export const calculateGroupStageStandings = ({
  pools = [],
  poolMembers = [],
  matches = [],
  participants = [],
}) => {
  const participantMap = new Map((Array.isArray(participants) ? participants : []).map((participant) => [participant.id, participant]));
  const membersByPoolId = new Map();
  const matchesByPoolId = new Map();

  (Array.isArray(poolMembers) ? poolMembers : []).forEach((member) => {
    if (!membersByPoolId.has(member.pool_id)) {
      membersByPoolId.set(member.pool_id, []);
    }
    membersByPoolId.get(member.pool_id).push(member);
  });

  (Array.isArray(matches) ? matches : []).forEach((match) => {
    if (!matchesByPoolId.has(match.pool_id)) {
      matchesByPoolId.set(match.pool_id, []);
    }
    matchesByPoolId.get(match.pool_id).push(match);
  });

  return [...(Array.isArray(pools) ? pools : [])]
    .sort(sortPoolsByOrder)
    .map((pool) => {
      const currentMembers = [...(membersByPoolId.get(pool.id) || [])].sort(sortMembersBySeed);
      const currentMatches = matchesByPoolId.get(pool.id) || [];
      const directWinnerLookup = buildDirectWinnerLookup(
        currentMatches.filter((match) => String(match?.match_status || '').trim().toLowerCase() === 'completed')
      );

      const rowMap = new Map(currentMembers.map((member) => {
        const participant = participantMap.get(member.participant_id) || null;
        return [member.participant_id, {
          member_id: member.id,
          participant_id: member.participant_id,
          display_name: participant?.display_name || 'Unknown Player',
          registration_status: participant?.registration_status || 'registered',
          seed_number: Number.isFinite(Number(member?.seed_number))
            ? Number(member.seed_number)
            : (Number.isFinite(Number(participant?.seed_number)) ? Number(participant.seed_number) : null),
          played: 0,
          wins: 0,
          losses: 0,
          points: 0,
          score_for: 0,
          score_against: 0,
          score_diff: 0,
        }];
      }));

      currentMatches.forEach((match) => {
        const status = String(match?.match_status || '').trim().toLowerCase();
        if (status !== 'completed') return;
        if (!match?.participant_a_id || !match?.participant_b_id || !match?.winner_participant_id) return;

        const rowA = rowMap.get(match.participant_a_id);
        const rowB = rowMap.get(match.participant_b_id);
        if (!rowA || !rowB) return;

        const scoreA = Number.isFinite(Number(match?.score_a)) ? Number(match.score_a) : 0;
        const scoreB = Number.isFinite(Number(match?.score_b)) ? Number(match.score_b) : 0;

        rowA.played += 1;
        rowB.played += 1;
        rowA.score_for += scoreA;
        rowA.score_against += scoreB;
        rowB.score_for += scoreB;
        rowB.score_against += scoreA;

        if (match.winner_participant_id === rowA.participant_id) {
          rowA.wins += 1;
          rowA.points += GROUP_STAGE_SCORING.WIN_POINTS;
          rowB.losses += 1;
          rowB.points += GROUP_STAGE_SCORING.LOSS_POINTS;
        } else if (match.winner_participant_id === rowB.participant_id) {
          rowB.wins += 1;
          rowB.points += GROUP_STAGE_SCORING.WIN_POINTS;
          rowA.losses += 1;
          rowA.points += GROUP_STAGE_SCORING.LOSS_POINTS;
        }

        rowA.score_diff = rowA.score_for - rowA.score_against;
        rowB.score_diff = rowB.score_for - rowB.score_against;
      });

      const rows = [...rowMap.values()]
        .sort((left, right) => compareStandingRows({
          left,
          right,
          directWinnerLookup,
        }))
        .map((row, index) => ({
          ...row,
          rank: index + 1,
        }));

      const {
        rows: finalRows,
        manualOverrideActive,
        manualOverrideOrder,
      } = applyManualStandingOverride({
        pool,
        rows,
      });

      return {
        pool,
        rows: finalRows,
        matches: currentMatches,
        manualOverrideActive,
        manualOverrideOrder,
      };
    });
};

export const buildGroupQualificationPreview = ({
  standings = [],
  qualifiersPerGroup = 2,
}) => {
  const safeQualifiersPerGroup = Math.max(Number.parseInt(qualifiersPerGroup, 10) || 0, 1);
  const qualifiers = [];

  for (let rank = 1; rank <= safeQualifiersPerGroup; rank += 1) {
    standings.forEach((poolStanding) => {
      const qualifyingRow = (poolStanding?.rows || []).find((row) => row.rank === rank);
      if (!qualifyingRow) return;
      qualifiers.push({
        qualification_seed: qualifiers.length + 1,
        pool_id: poolStanding.pool?.id || null,
        pool_name: poolStanding.pool?.pool_name || '-',
        pool_order: poolStanding.pool?.pool_order || null,
        pool_rank: rank,
        participant_id: qualifyingRow.participant_id,
        display_name: qualifyingRow.display_name,
        source_seed_number: qualifyingRow.seed_number,
        points: qualifyingRow.points,
        wins: qualifyingRow.wins,
        losses: qualifyingRow.losses,
        score_diff: qualifyingRow.score_diff,
      });
    });
  }

  return qualifiers;
};

export const validateGroupQualificationReadiness = ({
  standings = [],
  qualifiers = [],
}) => {
  const errors = [];
  const totalMatches = standings.reduce((sum, poolStanding) => sum + (poolStanding.matches || []).length, 0);
  const completedMatches = standings.reduce(
    (sum, poolStanding) => sum + (poolStanding.matches || []).filter((match) => String(match?.match_status || '').trim().toLowerCase() === 'completed').length,
    0
  );

  if (totalMatches === 0) {
    errors.push('Group matches belum dijana.');
  } else if (completedMatches < totalMatches) {
    errors.push('Lengkapkan semua group matches sebelum jana knockout stage.');
  }

  if ((Array.isArray(qualifiers) ? qualifiers.length : 0) < 2) {
    errors.push('Perlu sekurang-kurangnya 2 qualifier untuk knockout stage.');
  }

  return {
    canGenerateKnockout: errors.length === 0,
    totalMatches,
    completedMatches,
    pendingMatches: Math.max(totalMatches - completedMatches, 0),
    qualifierCount: Array.isArray(qualifiers) ? qualifiers.length : 0,
    errors,
    message: errors[0] || 'Group stage is ready to hand off qualifiers into knockout.',
  };
};

export const buildGroupQualificationSignature = (qualifiers = []) => (
  (Array.isArray(qualifiers) ? qualifiers : [])
    .map((qualifier) => `${qualifier.qualification_seed}:${qualifier.participant_id}`)
    .join('|')
);

export const getGroupStandingOverrideKey = () => GROUP_STANDING_OVERRIDE_KEY;
