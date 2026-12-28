import React, { useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  useAssignTournamentTeamMatchWinner,
  useCreateTournamentTeamBracketRunFromSnapshot,
  useFinalizeTournamentTeamBracketRun,
  useLatestTournamentTeamBracketRun,
  useLatestTournamentTeamBracketSnapshot,
  usePrepareTournamentTeamBracketSnapshot,
  useResetTournamentTeamMatchResult,
  useTournamentTeamBracketMatches,
  useTournamentTeams,
} from '@/plugins/tournament/hooks/useTournamentPlugin';
import { buildVisualTeamBracketRounds } from '@/plugins/tournament/config/teamBracketVisualModel.js';
import { groupTeamMatchesByRound } from '@/plugins/tournament/config/teamBracketRunSkeleton.js';
import { getTeamRunCompletionSummary } from '@/plugins/tournament/config/teamRunCompletion.js';
import {
  canAssignTeamWinner,
  canResetTeamMatch,
  getTeamWinnerActionOptions,
} from '@/plugins/tournament/config/teamMatchProgression.js';
import {
  evaluateMatchScoreState,
  getMatchFormatDisplayLabel,
  isManualWinnerAllowed,
  normalizeMatchFormat,
} from '@/plugins/tournament/config/matchScoring';
import { validateTournamentTeamBracketReadiness } from '@/plugins/tournament/config/teamBracketPreparation.js';
import { isRunFinalized } from '@/plugins/tournament/config/runStatuses';
import { normalizeTournamentStageFlow, TOURNAMENT_STAGE_FLOW } from '@/plugins/tournament/config/tournamentStages';
import { getBracketTypeLabel } from '@/plugins/tournament/config/tournamentTemplates';
import SingleEliminationBracketView from '@/plugins/tournament/components/bracket/SingleEliminationBracketView';
import { Loader2, ShieldAlert } from 'lucide-react';

const readinessClassMap = {
  ready: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  warning: 'border-amber-300 bg-amber-50 text-amber-700',
  not_ready: 'border-rose-300 bg-rose-50 text-rose-700',
};

const toDateLabel = (value) => {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '-';
  return new Intl.DateTimeFormat('ms-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
};

const TournamentTeamBracketSection = ({ tournament, tournamentId, userId, groupManaged = false }) => {
  const [isSnapshotConfirmOpen, setIsSnapshotConfirmOpen] = useState(false);
  const [isRunConfirmOpen, setIsRunConfirmOpen] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [resetTargetMatch, setResetTargetMatch] = useState(null);
  const [finalizeError, setFinalizeError] = useState('');
  const [scoreDrafts, setScoreDrafts] = useState({});
  const [scoreErrors, setScoreErrors] = useState({});
  const autoCommitInFlightRef = useRef({});

  const {
    data: teams = [],
    isLoading: isLoadingTeams,
    isError: isTeamsError,
    error: teamsError,
  } = useTournamentTeams({ tournamentId, userId });
  const {
    data: latestSnapshot,
    isLoading: isLoadingSnapshot,
    isError: isSnapshotError,
    error: snapshotError,
  } = useLatestTournamentTeamBracketSnapshot({ tournamentId, userId });
  const {
    data: latestRun,
    isLoading: isLoadingRun,
    isError: isRunError,
    error: runError,
  } = useLatestTournamentTeamBracketRun({ tournamentId, userId });
  const {
    data: runMatches = [],
    isLoading: isLoadingRunMatches,
    isError: isRunMatchesError,
    error: runMatchesError,
  } = useTournamentTeamBracketMatches({ runId: latestRun?.id, userId });

  const prepareSnapshotMutation = usePrepareTournamentTeamBracketSnapshot({ tournamentId, userId });
  const createRunMutation = useCreateTournamentTeamBracketRunFromSnapshot({ tournamentId, userId });
  const assignWinnerMutation = useAssignTournamentTeamMatchWinner({
    tournamentId,
    userId,
    runId: latestRun?.id,
  });
  const resetMatchMutation = useResetTournamentTeamMatchResult({
    tournamentId,
    userId,
    runId: latestRun?.id,
  });
  const finalizeRunMutation = useFinalizeTournamentTeamBracketRun({
    tournamentId,
    userId,
    runId: latestRun?.id,
  });

  const readiness = useMemo(
    () => validateTournamentTeamBracketReadiness({ tournament, teams }),
    [tournament, teams]
  );

  const readinessClass = readinessClassMap[readiness.level] || readinessClassMap.not_ready;
  const hasPreparedSnapshot = latestSnapshot?.snapshot_status === 'prepared';
  const groupedRounds = useMemo(() => groupTeamMatchesByRound(runMatches), [runMatches]);
  const runMatchesById = useMemo(
    () => Object.fromEntries((Array.isArray(runMatches) ? runMatches : []).map((match) => [match.id, match])),
    [runMatches]
  );
  const visualRounds = useMemo(
    () => buildVisualTeamBracketRounds({
      groupedRounds,
      totalRounds: Number(latestRun?.total_rounds || 0),
    }),
    [groupedRounds, latestRun?.total_rounds]
  );
  const completionSummary = useMemo(
    () => getTeamRunCompletionSummary({ run: latestRun, matches: runMatches }),
    [latestRun, runMatches]
  );

  const runIsFinalized = isRunFinalized(latestRun);
  const normalizedMatchFormat = normalizeMatchFormat(tournament?.match_format);
  const stageFlow = normalizeTournamentStageFlow(
    tournament?.settings_json?.stage_flow,
    TOURNAMENT_STAGE_FLOW.SINGLE_ELIMINATION
  );
  const isGroupManagedFlow = Boolean(groupManaged || stageFlow === TOURNAMENT_STAGE_FLOW.GROUP_TO_SINGLE_ELIMINATION);
  const canFinalizeRun = Boolean(latestRun?.id && completionSummary.canFinalize && !runIsFinalized);
  const bracketStatusLabel = useMemo(() => {
    if (!latestRun?.id) {
      if (isGroupManagedFlow) {
        return hasPreparedSnapshot ? 'KNOCKOUT PREPARED' : 'WAITING FOR QUALIFIERS';
      }
      return hasPreparedSnapshot ? 'PREPARED' : 'NOT GENERATED';
    }
    const runStatus = String(latestRun?.status || '').trim().toLowerCase();
    if (runStatus === 'completed') return 'COMPLETED';
    if (runStatus === 'prepared' || runStatus === 'draft') {
      if (Number(completionSummary.completedMatchCount || 0) > 0) return 'ACTIVE';
      return 'PREPARED';
    }
    return String(runStatus || 'prepared').toUpperCase();
  }, [completionSummary.completedMatchCount, hasPreparedSnapshot, isGroupManagedFlow, latestRun?.id, latestRun?.status]);

  const clearLocalScoreState = (matchId) => {
    setScoreDrafts((prev) => {
      if (!prev?.[matchId]) return prev;
      const next = { ...(prev || {}) };
      delete next[matchId];
      return next;
    });
    setScoreErrors((prev) => {
      if (!prev?.[matchId]) return prev;
      const next = { ...(prev || {}) };
      delete next[matchId];
      return next;
    });
  };

  const handlePrepareSnapshot = async (forceReprepare = false) => {
    try {
      await prepareSnapshotMutation.mutateAsync({ forceReprepare });
      toast.success(forceReprepare ? 'New team snapshot prepared.' : 'Team snapshot prepared.');
      setIsSnapshotConfirmOpen(false);
    } catch (mutationError) {
      toast.error(mutationError?.message || 'Failed to prepare team snapshot.');
    }
  };

  const handleGenerateRun = async (forceRegenerate = false) => {
    try {
      const result = await createRunMutation.mutateAsync({ forceRegenerate });
      toast.success(result?.reused ? 'Team bracket structure already exists for latest snapshot.' : 'Team bracket structure generated.');
      setIsRunConfirmOpen(false);
    } catch (mutationError) {
      toast.error(mutationError?.message || 'Failed to generate team bracket structure.');
    }
  };

  const handleAssignWinner = async ({
    matchId,
    selectedSide,
    scoreA,
    scoreB,
    silentSuccess = false,
  }) => {
    try {
      const result = await assignWinnerMutation.mutateAsync({
        matchId,
        selectedSide,
        scoreA,
        scoreB,
        matchFormat: tournament?.match_format,
      });
      clearLocalScoreState(matchId);
      if (!silentSuccess) {
        toast.success(result?.reused ? 'Winner already set for this team match.' : 'Team result saved and propagated.');
      }
    } catch (mutationError) {
      toast.error(mutationError?.message || 'Failed to save team result.');
    }
  };

  const getScoreDraft = (match) => {
    const draft = scoreDrafts?.[match.id] || {};
    return {
      scoreA: draft.scoreA ?? (Number.isInteger(match?.score_a) ? String(match.score_a) : ''),
      scoreB: draft.scoreB ?? (Number.isInteger(match?.score_b) ? String(match.score_b) : ''),
    };
  };

  const tryAutoCommitInlineScore = async ({ matchId, scoreA, scoreB }) => {
    const match = runMatchesById?.[matchId];
    if (!match || runIsFinalized) return;
    if (!canAssignTeamWinner(match)) return;
    if (isManualWinnerAllowed(normalizedMatchFormat)) return;
    if (assignWinnerMutation.isPending) return;

    const evaluation = evaluateMatchScoreState({
      matchFormat: normalizedMatchFormat,
      scoreA,
      scoreB,
    });

    if (evaluation.state !== 'complete' || !evaluation.normalized) return;

    const signature = `${normalizedMatchFormat}:${evaluation.normalized.scoreA}-${evaluation.normalized.scoreB}`;
    if (autoCommitInFlightRef.current?.[matchId] === signature) return;

    const currentScoreA = Number.isInteger(match.score_a) ? match.score_a : null;
    const currentScoreB = Number.isInteger(match.score_b) ? match.score_b : null;
    const currentWinnerSide = String(match?.winner_source_slot || '').trim().toUpperCase();

    if (
      currentScoreA === evaluation.normalized.scoreA
      && currentScoreB === evaluation.normalized.scoreB
      && currentWinnerSide === evaluation.normalized.winnerSide
    ) {
      return;
    }

    autoCommitInFlightRef.current = {
      ...(autoCommitInFlightRef.current || {}),
      [matchId]: signature,
    };

    try {
      await handleAssignWinner({
        matchId,
        selectedSide: evaluation.normalized.winnerSide,
        scoreA: evaluation.normalized.scoreA,
        scoreB: evaluation.normalized.scoreB,
        silentSuccess: true,
      });
    } finally {
      const latest = { ...(autoCommitInFlightRef.current || {}) };
      if (latest[matchId] === signature) {
        delete latest[matchId];
        autoCommitInFlightRef.current = latest;
      }
    }
  };

  const handleScoreDraftChange = (matchId, fieldKey, nextValue) => {
    const match = runMatchesById?.[matchId];
    if (!match) return;
    const safeValue = String(nextValue || '').replace(/[^0-9]/g, '');
    const previousDraft = scoreDrafts?.[matchId] || {};
    const nextDraft = {
      ...previousDraft,
      [fieldKey]: safeValue,
    };

    const nextScoreA = nextDraft.scoreA ?? (Number.isInteger(match?.score_a) ? String(match.score_a) : '');
    const nextScoreB = nextDraft.scoreB ?? (Number.isInteger(match?.score_b) ? String(match.score_b) : '');
    const evaluation = evaluateMatchScoreState({
      matchFormat: normalizedMatchFormat,
      scoreA: nextScoreA,
      scoreB: nextScoreB,
    });

    setScoreDrafts((prev) => ({
      ...(prev || {}),
      [matchId]: nextDraft,
    }));

    setScoreErrors((prev) => {
      const next = { ...(prev || {}) };
      if (evaluation.state === 'invalid') {
        next[matchId] = evaluation.reason || 'Invalid score input.';
      } else {
        delete next[matchId];
      }
      return next;
    });

    if (evaluation.state === 'complete') {
      void tryAutoCommitInlineScore({ matchId, scoreA: nextScoreA, scoreB: nextScoreB });
    }
  };

  const handleResetMatch = async () => {
    if (!resetTargetMatch?.id) {
      setIsResetConfirmOpen(false);
      return;
    }

    try {
      await resetMatchMutation.mutateAsync({ matchId: resetTargetMatch.id });
      toast.success('Team match reopened successfully.');
      clearLocalScoreState(resetTargetMatch.id);
      setResetTargetMatch(null);
      setIsResetConfirmOpen(false);
    } catch (mutationError) {
      toast.error(mutationError?.message || 'Failed to reopen team match.');
    }
  };

  const handleFinalizeRun = async () => {
    setFinalizeError('');
    try {
      await finalizeRunMutation.mutateAsync();
      toast.success('Team tournament run finalized and locked.');
    } catch (mutationError) {
      const message = mutationError?.message || 'Failed to finalize team tournament run.';
      setFinalizeError(message);
      toast.error(message);
    }
  };

  const renderOrganizerInlineControls = (viewMatch) => {
    const match = runMatchesById?.[viewMatch?.id];
    if (!match) return null;

    const winnerOptions = getTeamWinnerActionOptions(match);
    const matchSupportsManualWinner = isManualWinnerAllowed(normalizedMatchFormat);
    const supportsScoreInput = !matchSupportsManualWinner && String(match.match_status || '').trim() !== 'bye';
    const allowedWinnerOptions = winnerOptions.filter((option) => (
      matchSupportsManualWinner || option.value === 'BYE'
    ));
    const allowWinnerAction = !runIsFinalized && canAssignTeamWinner(match) && allowedWinnerOptions.length > 0;
    const allowScoreEntry = !runIsFinalized && canAssignTeamWinner(match) && supportsScoreInput;
    const allowResetAction = !runIsFinalized && canResetTeamMatch(match);
    const isUpdatingThisMatch = assignWinnerMutation.isPending
      && assignWinnerMutation.variables?.matchId === match.id;
    const isResettingThisMatch = resetMatchMutation.isPending
      && resetMatchMutation.variables?.matchId === match.id;
    const scoreDraft = getScoreDraft(match);
    const scoreError = scoreErrors?.[match.id] || '';
    const scoreEvaluation = evaluateMatchScoreState({
      matchFormat: normalizedMatchFormat,
      scoreA: scoreDraft.scoreA,
      scoreB: scoreDraft.scoreB,
    });
    const showIncompleteHint = allowScoreEntry
      && !scoreError
      && (scoreEvaluation.state === 'incomplete' || scoreEvaluation.state === 'empty');

    return (
      <div className="space-y-2">
        {allowWinnerAction ? (
          <div className="flex flex-wrap gap-1.5">
            {allowedWinnerOptions.map((option) => (
              <Button
                key={`${match.id}-${option.value}`}
                type="button"
                size="sm"
                variant={option.value === 'BYE' ? 'default' : 'outline'}
                className={option.value === 'BYE' ? 'brand-gradient brand-gradient-hover text-white' : undefined}
                disabled={assignWinnerMutation.isPending}
                onClick={() => handleAssignWinner({ matchId: match.id, selectedSide: option.value })}
              >
                {isUpdatingThisMatch ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Saving...
                  </>
                ) : option.label}
              </Button>
            ))}
          </div>
        ) : null}

        {allowScoreEntry ? (
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              className="h-8 rounded-md border border-input bg-white px-2 text-sm"
              value={scoreDraft.scoreA}
              onChange={(event) => handleScoreDraftChange(match.id, 'scoreA', event.target.value)}
              disabled={assignWinnerMutation.isPending}
              aria-label={`Score ${match.team_a_name || 'Team A'}`}
            />
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              className="h-8 rounded-md border border-input bg-white px-2 text-sm"
              value={scoreDraft.scoreB}
              onChange={(event) => handleScoreDraftChange(match.id, 'scoreB', event.target.value)}
              disabled={assignWinnerMutation.isPending}
              aria-label={`Score ${match.team_b_name || 'Team B'}`}
            />
          </div>
        ) : null}

        {scoreError ? <p className="text-[11px] text-rose-700">{scoreError}</p> : null}
        {showIncompleteHint ? (
          <p className="text-[11px] text-muted-foreground">
            {scoreEvaluation.reason || 'Enter complete result to auto-commit.'}
          </p>
        ) : null}

        {allowResetAction ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            disabled={resetMatchMutation.isPending || assignWinnerMutation.isPending}
            onClick={() => {
              setResetTargetMatch(match);
              setIsResetConfirmOpen(true);
            }}
          >
            {isResettingThisMatch ? (
              <>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                Reopening...
              </>
            ) : 'Reopen Match'}
          </Button>
        ) : null}
      </div>
    );
  };

  if (isLoadingTeams || isLoadingSnapshot || isLoadingRun) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading team bracket flow...
        </CardContent>
      </Card>
    );
  }

  if (isTeamsError || isSnapshotError || isRunError || isRunMatchesError) {
    return (
      <Card className="border-rose-300">
        <CardContent className="py-6 text-sm text-rose-700">
          Failed to load team bracket flow.{' '}
          {[teamsError?.message, snapshotError?.message, runError?.message, runMatchesError?.message]
            .filter(Boolean)
            .join(' ')}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="border-primary/20">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Team Single Elimination</CardTitle>
              <CardDescription>
                {isGroupManagedFlow
                  ? 'Knockout bracket untuk team flow ini dijana daripada qualifier group stage. Gunakan tab Groups untuk review dan handoff.'
                  : 'Step 1: lock ready rosters. Step 2: prepare team snapshot. Step 3: generate bracket and enter series scores.'}
              </CardDescription>
            </div>
            {!isGroupManagedFlow ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  className="brand-gradient brand-gradient-hover text-white"
                  disabled={prepareSnapshotMutation.isPending || runIsFinalized}
                  onClick={() => {
                    if (hasPreparedSnapshot) {
                      setIsSnapshotConfirmOpen(true);
                      return;
                    }
                    void handlePrepareSnapshot(false);
                  }}
                >
                  {prepareSnapshotMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Preparing...
                    </>
                  ) : 'Prepare Snapshot'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!hasPreparedSnapshot || createRunMutation.isPending || runIsFinalized}
                  onClick={() => {
                    if (latestRun?.id && latestRun.snapshot_id !== latestSnapshot?.id && String(latestRun.status || '').trim() === 'prepared') {
                      setIsRunConfirmOpen(true);
                      return;
                    }
                    void handleGenerateRun(false);
                  }}
                >
                  {createRunMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Generating...
                    </>
                  ) : 'Generate Bracket Structure'}
                </Button>
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className={`rounded-lg border px-3 py-2 text-sm font-medium ${readinessClass}`}>
            {isGroupManagedFlow && !latestRun?.id
              ? 'Knockout bracket akan tersedia selepas qualification review di tab Groups disahkan dan handoff dijalankan.'
              : readiness.message}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Bracket Type</p>
              <p className="text-sm font-semibold">{getBracketTypeLabel(tournament?.bracket_type)}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Ready Teams</p>
              <p className="text-sm font-semibold">{readiness.readyTeamCount}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Incomplete Teams</p>
              <p className="text-sm font-semibold">{readiness.draftTeamCount}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Auto Seeds</p>
              <p className="text-sm font-semibold">{readiness.autoSeedCount}</p>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Bracket Status</p>
              <p className="text-sm font-semibold">{bracketStatusLabel}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Match Format</p>
              <p className="text-sm font-semibold">{getMatchFormatDisplayLabel(tournament?.match_format)}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Roster Lock</p>
              <p className="text-sm font-semibold">{latestRun?.id || isGroupManagedFlow ? 'Locked' : 'Unlocked'}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {latestSnapshot ? (
        <Card className="border-primary/20">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Latest Team Snapshot</CardTitle>
            <CardDescription>
              Created: {toDateLabel(latestSnapshot.created_at)} | Status: {latestSnapshot.snapshot_status}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Teams</p>
              <p className="text-sm font-semibold">{latestSnapshot.team_count}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Seeded</p>
              <p className="text-sm font-semibold">{latestSnapshot.seeded_count}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Bracket Type</p>
              <p className="text-sm font-semibold">{getBracketTypeLabel(latestSnapshot.bracket_type)}</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-dashed border-primary/30">
          <CardContent className="py-8 text-center">
            <ShieldAlert className="mx-auto h-6 w-6 text-primary/70" />
            <p className="mt-2 text-sm font-semibold">{isGroupManagedFlow ? 'Knockout snapshot belum tersedia' : 'No team snapshot prepared yet'}</p>
            <p className="text-sm text-muted-foreground">
              {isGroupManagedFlow
                ? 'Lengkapkan team group stage dan jana knockout handoff di tab Groups.'
                : 'Prepare team snapshot after all rosters are ready.'}
            </p>
          </CardContent>
        </Card>
      )}

      {latestRun ? (
        <Card className="border-primary/20">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="text-base">Team Bracket Run</CardTitle>
                <CardDescription>
                  Created: {toDateLabel(latestRun.created_at)} | Status: {latestRun.status}
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                className="brand-gradient brand-gradient-hover text-white"
                disabled={!canFinalizeRun || finalizeRunMutation.isPending}
                onClick={handleFinalizeRun}
              >
                {finalizeRunMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    Finalizing...
                  </>
                ) : 'Finalize Tournament'}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-lg border bg-muted/20 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Completion</p>
                <p className="text-sm font-semibold">{completionSummary.progressLabel}</p>
              </div>
              <div className="rounded-lg border bg-muted/20 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Champion</p>
                <p className="text-sm font-semibold">{completionSummary.championName || '-'}</p>
              </div>
              <div className="rounded-lg border bg-muted/20 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Completed At</p>
                <p className="text-sm font-semibold">{completionSummary.completedAt ? toDateLabel(completionSummary.completedAt) : '-'}</p>
              </div>
              <div className="rounded-lg border bg-muted/20 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Round Count</p>
                <p className="text-sm font-semibold">{latestRun.total_rounds}</p>
              </div>
              <div className="rounded-lg border bg-muted/20 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Teams</p>
                <p className="text-sm font-semibold">{latestRun.team_count}</p>
              </div>
            </div>

            {!runIsFinalized && !completionSummary.canFinalize ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                {completionSummary.finalizeReason || 'Run is not ready for finalization yet.'}
              </div>
            ) : null}

            {finalizeError ? (
              <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {finalizeError}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {latestRun ? (
        <Card className="border-primary/20">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Playable Team Bracket</CardTitle>
            <CardDescription>
              BO3/BO5 auto-commits when score reaches a valid complete result.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoadingRunMatches ? (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading team matches...
              </div>
            ) : groupedRounds.length === 0 ? (
              <div className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
                No team match skeleton generated.
              </div>
            ) : (
              <SingleEliminationBracketView
                rounds={visualRounds}
                totalRounds={Number(latestRun.total_rounds || 0)}
                mode="organizer"
                isFinalized={runIsFinalized}
                renderOrganizerControls={renderOrganizerInlineControls}
              />
            )}
          </CardContent>
        </Card>
      ) : null}

      <AlertDialog open={isSnapshotConfirmOpen} onOpenChange={setIsSnapshotConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Create a fresh team snapshot?</AlertDialogTitle>
            <AlertDialogDescription>
              A prepared team snapshot already exists. Continuing will archive it and generate a new one from current ready rosters.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => handlePrepareSnapshot(true)}
              disabled={prepareSnapshotMutation.isPending}
            >
              {prepareSnapshotMutation.isPending ? 'Preparing...' : 'Create New Snapshot'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isRunConfirmOpen} onOpenChange={setIsRunConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Regenerate team bracket structure?</AlertDialogTitle>
            <AlertDialogDescription>
              A prepared team bracket run already exists from an older snapshot. Continuing will archive that run and generate a new structure from latest snapshot.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => handleGenerateRun(true)}
              disabled={createRunMutation.isPending}
            >
              {createRunMutation.isPending ? 'Generating...' : 'Regenerate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={isResetConfirmOpen}
        onOpenChange={(open) => {
          setIsResetConfirmOpen(open);
          if (!open) setResetTargetMatch(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reopen this team match result?</AlertDialogTitle>
            <AlertDialogDescription>
              This will clear the winner on this team match and remove propagated downstream slot only if it is still safe.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleResetMatch}
              disabled={resetMatchMutation.isPending}
            >
              {resetMatchMutation.isPending ? 'Reopening...' : 'Reopen Match'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default TournamentTeamBracketSection;
