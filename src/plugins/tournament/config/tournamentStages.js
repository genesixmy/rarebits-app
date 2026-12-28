import { TOURNAMENT_STATUS, normalizeTournamentStatus } from '@/plugins/tournament/config/tournamentStatus';

export const TOURNAMENT_STAGE_TYPE = Object.freeze({
  GROUP_STAGE: 'group_stage',
  SINGLE_ELIMINATION: 'single_elimination',
});

export const TOURNAMENT_STAGE_STATUS = Object.freeze({
  DRAFT: 'draft',
  READY: 'ready',
  ONGOING: 'ongoing',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
});

export const TOURNAMENT_STAGE_FLOW = Object.freeze({
  SINGLE_ELIMINATION: 'single_elimination',
  GROUP_TO_SINGLE_ELIMINATION: 'group_to_single_elimination',
});

const STAGE_TYPE_LABELS = Object.freeze({
  [TOURNAMENT_STAGE_TYPE.GROUP_STAGE]: 'Group Stage',
  [TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION]: 'Single Elimination',
});

const STAGE_STATUS_LABELS = Object.freeze({
  [TOURNAMENT_STAGE_STATUS.DRAFT]: 'Draft',
  [TOURNAMENT_STAGE_STATUS.READY]: 'Ready',
  [TOURNAMENT_STAGE_STATUS.ONGOING]: 'Ongoing',
  [TOURNAMENT_STAGE_STATUS.COMPLETED]: 'Completed',
  [TOURNAMENT_STAGE_STATUS.CANCELLED]: 'Cancelled',
});

export const normalizeTournamentStageType = (value, fallback = TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION) => {
  const normalized = String(value || '').trim().toLowerCase();
  if (Object.values(TOURNAMENT_STAGE_TYPE).includes(normalized)) {
    return normalized;
  }
  return Object.values(TOURNAMENT_STAGE_TYPE).includes(fallback)
    ? fallback
    : TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION;
};

export const normalizeTournamentStageStatus = (value, fallback = TOURNAMENT_STAGE_STATUS.DRAFT) => {
  const normalized = String(value || '').trim().toLowerCase();
  if (Object.values(TOURNAMENT_STAGE_STATUS).includes(normalized)) {
    return normalized;
  }
  return Object.values(TOURNAMENT_STAGE_STATUS).includes(fallback)
    ? fallback
    : TOURNAMENT_STAGE_STATUS.DRAFT;
};

export const normalizeTournamentStageFlow = (value, fallback = TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION) => {
  const normalized = String(value || '').trim().toLowerCase();
  if (Object.values(TOURNAMENT_STAGE_FLOW).includes(normalized)) {
    return normalized;
  }
  return Object.values(TOURNAMENT_STAGE_FLOW).includes(fallback)
    ? fallback
    : TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION;
};

export const getTournamentStageTypeLabel = (value) => (
  STAGE_TYPE_LABELS[normalizeTournamentStageType(value)] || STAGE_TYPE_LABELS[TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION]
);

export const getTournamentStageStatusLabel = (value) => (
  STAGE_STATUS_LABELS[normalizeTournamentStageStatus(value)] || STAGE_STATUS_LABELS[TOURNAMENT_STAGE_STATUS.DRAFT]
);

export const deriveTournamentStageStatusFromTournamentStatus = (tournamentStatus) => {
  const normalizedTournamentStatus = normalizeTournamentStatus(tournamentStatus, TOURNAMENT_STATUS.DRAFT);
  if (normalizedTournamentStatus === TOURNAMENT_STATUS.READY) return TOURNAMENT_STAGE_STATUS.READY;
  if (normalizedTournamentStatus === TOURNAMENT_STATUS.ONGOING) return TOURNAMENT_STAGE_STATUS.ONGOING;
  if (normalizedTournamentStatus === TOURNAMENT_STATUS.COMPLETED) return TOURNAMENT_STAGE_STATUS.COMPLETED;
  if (normalizedTournamentStatus === TOURNAMENT_STATUS.CANCELLED) return TOURNAMENT_STAGE_STATUS.CANCELLED;
  return TOURNAMENT_STAGE_STATUS.DRAFT;
};

export const buildTournamentStageBlueprints = ({
  tournament,
  flowMode = TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION,
}) => {
  const normalizedFlowMode = normalizeTournamentStageFlow(
    flowMode || tournament?.settings_json?.stage_flow,
    TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION
  );
  const baseStatus = deriveTournamentStageStatusFromTournamentStatus(tournament?.status);

  if (normalizedFlowMode === TOURNAMENT_STAGE_FLOW.GROUP_TO_SINGLE_ELIMINATION) {
    return [
      {
        stage_order: 1,
        stage_type: TOURNAMENT_STAGE_TYPE.GROUP_STAGE,
        name: 'Group Stage',
        status: baseStatus,
        settings_json: {
          flow_mode: normalizedFlowMode,
          stage_role: 'qualifier',
        },
      },
      {
        stage_order: 2,
        stage_type: TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION,
        name: 'Knockout Stage',
        status: TOURNAMENT_STAGE_STATUS.DRAFT,
        settings_json: {
          flow_mode: normalizedFlowMode,
          stage_role: 'finals',
        },
      },
    ];
  }

  return [
    {
      stage_order: 1,
      stage_type: TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION,
      name: 'Knockout Stage',
      status: baseStatus,
      settings_json: {
        flow_mode: TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION,
        stage_role: 'primary',
      },
    },
  ];
};
