import { buildVisualBracketRounds } from '@/plugins/tournament/config/bracketVisualModel';

const toBracketLikeMatch = (match = {}) => ({
  ...match,
  participant_a_name: match?.team_a_name || null,
  participant_b_name: match?.team_b_name || null,
  participant_a_snapshot_ref: match?.team_a_snapshot_ref || null,
  participant_b_snapshot_ref: match?.team_b_snapshot_ref || null,
  winner_participant_name: match?.winner_team_name || null,
  winner_snapshot_ref: match?.winner_snapshot_ref || null,
});

export const buildVisualTeamBracketRounds = ({ groupedRounds = [], totalRounds }) => (
  buildVisualBracketRounds({
    groupedRounds: (Array.isArray(groupedRounds) ? groupedRounds : []).map((round) => ({
      ...round,
      matches: (Array.isArray(round?.matches) ? round.matches : []).map((match) => toBracketLikeMatch(match)),
    })),
    totalRounds,
  })
);
