import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  useAutoAssignTournamentGroupPools,
  useBootstrapTournamentGroupPools,
  useClearTournamentGroupStandingOverride,
  useClearTournamentGroupAssignments,
  useClearTournamentGroupMatchResult,
  useConfirmTournamentGroupQualificationReview,
  useCreateKnockoutFromGroupStage,
  useGenerateTournamentGroupMatches,
  useMoveTournamentGroupPoolMember,
  useReorderTournamentGroupPoolMember,
  useReorderTournamentGroupStandingOverride,
  useResetTournamentGroupQualificationReview,
  useTournamentGroupPools,
  useTournamentGroupStageSummary,
  useSaveTournamentGroupMatchResult,
} from '@/plugins/tournament/hooks/useTournamentPlugin';
import { getMatchFormatDisplayLabel, validateMatchScore } from '@/plugins/tournament/config/matchScoring';
import { getTournamentStageStatusLabel, getTournamentStageTypeLabel } from '@/plugins/tournament/config/tournamentStages';
import { ArrowDown, ArrowUp, CalendarDays, CheckCircle2, ChevronRight, Loader2, MoveRight, Shuffle, Swords, Trophy, Users, XCircle } from 'lucide-react';

const formatDateLabel = (value) => {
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

const statusBadgeClassMap = {
  draft: 'border-slate-300 bg-slate-100 text-slate-700',
  pending: 'border-slate-300 bg-slate-100 text-slate-700',
  ready: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  ongoing: 'border-amber-300 bg-amber-50 text-amber-700',
  completed: 'border-primary/30 bg-primary/10 text-primary',
  locked: 'border-slate-300 bg-slate-100 text-slate-700',
  cancelled: 'border-rose-300 bg-rose-50 text-rose-700',
};

const getPoolCompletionBadge = ({
  totalMatches,
  completedMatches,
}) => {
  if (totalMatches === 0) {
    return {
      label: 'Setup',
      className: 'border-slate-300 bg-slate-100 text-slate-700',
    };
  }

  if (completedMatches >= totalMatches) {
    return {
      label: 'Pool Complete',
      className: 'border-emerald-300 bg-emerald-50 text-emerald-700',
    };
  }

  return {
    label: 'In Progress',
    className: 'border-amber-300 bg-amber-50 text-amber-700',
  };
};

const GroupMatchResultEditor = ({
  match,
  matchFormatLabel,
  onSave,
  onClear,
  isSaving,
  isClearing,
  isLocked,
}) => {
  const [scoreA, setScoreA] = useState(match?.score_a ?? '');
  const [scoreB, setScoreB] = useState(match?.score_b ?? '');
  const lastSubmittedSignatureRef = useRef('');

  useEffect(() => {
    setScoreA(match?.score_a ?? '');
    setScoreB(match?.score_b ?? '');
    lastSubmittedSignatureRef.current = `${match?.score_a ?? ''}:${match?.score_b ?? ''}`;
  }, [match?.id, match?.score_a, match?.score_b]);

  const normalizedStatus = String(match?.match_status || 'pending').trim().toLowerCase();
  const canEdit = !isLocked && (normalizedStatus === 'ready' || normalizedStatus === 'completed');
  const validation = useMemo(() => validateMatchScore({
    matchFormat: matchFormatLabel,
    scoreA,
    scoreB,
  }), [matchFormatLabel, scoreA, scoreB]);
  const currentCommittedSignature = `${match?.score_a ?? ''}:${match?.score_b ?? ''}`;
  const currentDraftSignature = `${scoreA}:${scoreB}`;
  const shouldAutoSave = canEdit
    && validation.isValid
    && validation.normalized
    && currentDraftSignature !== currentCommittedSignature
    && currentDraftSignature !== lastSubmittedSignatureRef.current
    && !isSaving
    && !isClearing;

  useEffect(() => {
    if (!shouldAutoSave) return undefined;

    const timer = window.setTimeout(() => {
      lastSubmittedSignatureRef.current = currentDraftSignature;
      onSave({
        matchId: match.id,
        scoreA,
        scoreB,
      });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [shouldAutoSave, currentDraftSignature, match?.id, onSave, scoreA, scoreB]);

  const helperText = isLocked
    ? 'Group stage dikunci selepas knockout stage dijana.'
    : !String(scoreA).trim() && !String(scoreB).trim()
    ? 'Isi score lengkap. Result akan autosave bila sah.'
    : validation.isValid
      ? 'Score sah. Autosave akan berlaku secara automatik.'
      : validation.reason || 'Score belum lengkap.';

  return (
    <div className="rounded-lg border bg-background px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          Round {match.round_index} - Match {match.match_index}
        </p>
        <span className={`rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-wide ${statusBadgeClassMap[normalizedStatus] || statusBadgeClassMap.pending}`}>
          {normalizedStatus.replace(/_/g, ' ')}
        </span>
      </div>

      <div className="mt-3 grid gap-2 lg:grid-cols-[minmax(0,1fr)_88px_88px_minmax(0,1fr)] lg:items-end">
        <div className="rounded-lg border bg-muted/20 px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Slot A</p>
          <p className="truncate text-sm font-semibold">{match.participant_a_name || 'TBD'}</p>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Score A</label>
          <Input
            type="number"
            min="0"
            value={scoreA}
            disabled={!canEdit || isSaving || isClearing}
            onChange={(event) => setScoreA(event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Score B</label>
          <Input
            type="number"
            min="0"
            value={scoreB}
            disabled={!canEdit || isSaving || isClearing}
            onChange={(event) => setScoreB(event.target.value)}
          />
        </div>
        <div className="rounded-lg border bg-muted/20 px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Slot B</p>
          <p className="truncate text-sm font-semibold">{match.participant_b_name || 'TBD'}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{matchFormatLabel}</span>
          {match.completed_at ? (
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="h-3.5 w-3.5" />
              {formatDateLabel(match.completed_at)}
            </span>
          ) : null}
          </div>
          <p className={`text-[11px] ${validation.isValid ? 'text-emerald-700' : 'text-muted-foreground'}`}>
            {helperText}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {normalizedStatus === 'completed' ? (
            <button
              type="button"
              className="text-xs font-medium text-primary hover:underline"
              disabled={isLocked || isClearing || isSaving}
              onClick={() => onClear({ matchId: match.id })}
            >
              {isClearing ? 'Resetting...' : 'Clear Result'}
            </button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canEdit || isSaving || isClearing}
            onClick={() => onSave({
              matchId: match.id,
              scoreA,
              scoreB,
            })}
          >
            {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save Now
          </Button>
        </div>
      </div>
    </div>
  );
};

const TournamentGroupStageSection = ({
  tournament,
  tournamentId,
  userId,
  groupStage,
}) => {
  const {
    data: pools,
    isLoading: isLoadingPools,
  } = useTournamentGroupPools({ stageId: groupStage?.id, userId, enabled: Boolean(groupStage?.id) });
  const {
    data: groupSummary,
    isLoading: isLoadingSummary,
    isError,
    error,
  } = useTournamentGroupStageSummary({
    tournamentId,
    stageId: groupStage?.id,
    userId,
    enabled: Boolean(groupStage?.id),
  });
  const [moveTargets, setMoveTargets] = useState({});

  const bootstrapPoolsMutation = useBootstrapTournamentGroupPools({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const autoAssignMutation = useAutoAssignTournamentGroupPools({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const clearAssignmentsMutation = useClearTournamentGroupAssignments({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const generateMatchesMutation = useGenerateTournamentGroupMatches({
    stageId: groupStage?.id,
    userId,
  });
  const moveMemberMutation = useMoveTournamentGroupPoolMember({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const reorderMemberMutation = useReorderTournamentGroupPoolMember({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const reorderStandingMutation = useReorderTournamentGroupStandingOverride({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const clearStandingOverrideMutation = useClearTournamentGroupStandingOverride({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const confirmQualificationReviewMutation = useConfirmTournamentGroupQualificationReview({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const resetQualificationReviewMutation = useResetTournamentGroupQualificationReview({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const saveMatchMutation = useSaveTournamentGroupMatchResult({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const clearMatchMutation = useClearTournamentGroupMatchResult({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });
  const createKnockoutMutation = useCreateKnockoutFromGroupStage({
    tournamentId,
    stageId: groupStage?.id,
    userId,
  });

  const settings = groupSummary?.settings || {
    pool_count: 0,
    qualifiers_per_group: 0,
    match_format: tournament?.settings_json?.group_stage?.match_format || tournament?.match_format,
    round_time_minutes: tournament?.settings_json?.group_stage?.round_time_minutes || tournament?.round_time_minutes,
  };
  const standings = groupSummary?.standings || [];
  const qualifiers = groupSummary?.qualifiers || [];
  const readiness = groupSummary?.readiness || {
    canGenerateKnockout: false,
    totalMatches: 0,
    completedMatches: 0,
    pendingMatches: 0,
    qualifierCount: 0,
    message: 'Group summary belum tersedia.',
    errors: [],
    knockoutAlreadyGenerated: false,
  };
  const groupStageLocked = Boolean(readiness.knockoutAlreadyGenerated);

  const handleAction = async (runner, successMessage) => {
    try {
      await runner();
      toast.success(successMessage);
    } catch (actionError) {
      toast.error(actionError?.message || 'Operasi group stage gagal.');
    }
  };

  const handleManualGroupEdit = async ({
    runner,
    successMessage,
  }) => {
    try {
      const result = await runner();
      const resetSuffix = Number(result?.resetCount || 0) > 0
        ? ' Jadual group match sedia ada dikosongkan; jana semula round robin selepas semak assignment.'
        : '';
      toast.success(`${successMessage}${resetSuffix}`);
    } catch (actionError) {
      toast.error(actionError?.message || 'Kemaskini group assignment gagal.');
    }
  };

  if (!groupStage?.id) {
    return (
      <Card className="border-primary/20">
        <CardContent className="py-6 text-sm text-muted-foreground">
          Tournament ini belum mempunyai group stage.
        </CardContent>
      </Card>
    );
  }

  if (isError) {
    return (
      <Card className="border-rose-300">
        <CardContent className="py-6 text-sm text-rose-700">
          Gagal memuatkan group stage. {error?.message || 'Sila cuba semula.'}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="border-primary/20">
        <CardContent className="space-y-4 py-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">{groupStage.name}</p>
              <p className="text-xs text-muted-foreground">
                Group stage sekarang menyokong result entry, derived standings, dan qualifier handoff ke knockout. Manual move player dan tiebreak override masih deferred.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-full border border-primary/20 bg-primary/5 px-2.5 py-1 font-medium text-primary">
                {getTournamentStageTypeLabel(groupStage.stage_type)}
              </span>
              <span className={`rounded-full border px-2.5 py-1 font-medium ${statusBadgeClassMap[String(groupStage.status || 'draft').trim().toLowerCase()] || statusBadgeClassMap.draft}`}>
                {getTournamentStageStatusLabel(groupStage.status)}
              </span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Configured Groups</p>
              <p className="mt-1 text-lg font-semibold">{settings.pool_count}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Match Progress</p>
              <p className="mt-1 text-lg font-semibold">{readiness.completedMatches}/{readiness.totalMatches}</p>
              <p className="text-xs text-muted-foreground">{readiness.pendingMatches} pending</p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Qualifiers Per Group</p>
              <p className="mt-1 text-lg font-semibold">{settings.qualifiers_per_group}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Group Match Format</p>
              <p className="mt-1 text-lg font-semibold">{getMatchFormatDisplayLabel(settings.match_format)}</p>
              <p className="text-xs text-muted-foreground">{settings.round_time_minutes} min / round</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={groupStageLocked || bootstrapPoolsMutation.isPending || isLoadingPools}
              onClick={() => handleAction(
                () => bootstrapPoolsMutation.mutateAsync(),
                'Group pools berjaya disediakan.'
              )}
            >
              {bootstrapPoolsMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Users className="mr-2 h-4 w-4" />}
              Create Group Pools
            </Button>
              <Button
                type="button"
                variant="outline"
                disabled={groupStageLocked || autoAssignMutation.isPending || (pools || []).length === 0}
              onClick={() => handleAction(
                () => autoAssignMutation.mutateAsync(),
                'Peserta berjaya diagih ke group.'
              )}
            >
              {autoAssignMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Shuffle className="mr-2 h-4 w-4" />}
              Auto Assign Players
            </Button>
              <Button
                type="button"
                variant="outline"
                disabled={groupStageLocked || clearAssignmentsMutation.isPending || standings.every((poolStanding) => (poolStanding.rows || []).length === 0)}
              onClick={() => handleAction(
                () => clearAssignmentsMutation.mutateAsync(),
                'Group assignments berjaya dikosongkan.'
              )}
            >
              {clearAssignmentsMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <XCircle className="mr-2 h-4 w-4" />}
              Clear Assignments
            </Button>
              <Button
                type="button"
                className="brand-gradient brand-gradient-hover text-white"
                disabled={groupStageLocked || generateMatchesMutation.isPending || standings.every((poolStanding) => (poolStanding.rows || []).length < 2)}
              onClick={() => handleAction(
                () => generateMatchesMutation.mutateAsync(),
                'Round robin group matches berjaya dijana.'
              )}
            >
              {generateMatchesMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Swords className="mr-2 h-4 w-4" />}
              Generate Round Robin Matches
            </Button>
          </div>

          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Manual move atau reseed pemain akan reset jadual group match yang belum selesai. Result yang sudah completed akan block perubahan ini.
          </div>
        </CardContent>
      </Card>

      <Card className="border-primary/20">
        <CardContent className="space-y-4 py-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Qualification Preview</p>
              <p className="text-xs text-muted-foreground">{readiness.message}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {readiness.reviewConfirmed ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Review confirmed
                </span>
              ) : (
                <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
                  Review required
                </span>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={!readiness.canGenerateKnockout || readiness.knockoutAlreadyGenerated || confirmQualificationReviewMutation.isPending}
                onClick={() => handleAction(
                  () => confirmQualificationReviewMutation.mutateAsync(),
                  'Qualification review berjaya disahkan.'
                )}
              >
                {confirmQualificationReviewMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                Confirm Review
              </Button>
              {readiness.reviewConfirmed ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={readiness.knockoutAlreadyGenerated || resetQualificationReviewMutation.isPending}
                  onClick={() => handleAction(
                    () => resetQualificationReviewMutation.mutateAsync(),
                    'Qualification review berjaya direset.'
                  )}
                >
                  {resetQualificationReviewMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Reset Review
                </Button>
              ) : null}
              <Button
                type="button"
                className="brand-gradient brand-gradient-hover text-white"
                disabled={!readiness.canGenerateKnockout || !readiness.reviewConfirmed || readiness.knockoutAlreadyGenerated || createKnockoutMutation.isPending}
                onClick={() => handleAction(
                  () => createKnockoutMutation.mutateAsync(),
                  'Qualifiers berjaya dihantar ke knockout stage.'
                )}
              >
                {createKnockoutMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trophy className="mr-2 h-4 w-4" />}
                Generate Knockout Stage
              </Button>
            </div>
          </div>

          {readiness.knockoutAlreadyGenerated ? (
            <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-primary">
              Knockout stage sudah dijana. Group stage kini dikunci dan review tidak lagi boleh disahkan semula. Teruskan di tab <span className="font-semibold">Bracket</span>.
            </div>
          ) : null}

          {!readiness.knockoutAlreadyGenerated && readiness.canGenerateKnockout ? (
            <div className="rounded-lg border border-border bg-muted/10 px-3 py-2 text-xs text-muted-foreground">
              {readiness.reviewConfirmed
                ? `Qualification review disahkan pada ${formatDateLabel(readiness.qualificationReview?.confirmed_at)}.`
                : 'Semak qualifier dan sahkan review dahulu sebelum jana knockout stage.'}
            </div>
          ) : null}

          <div className="grid gap-2 md:grid-cols-3">
            <div className={`rounded-lg border px-3 py-2 text-sm ${readiness.totalMatches > 0 && readiness.completedMatches === readiness.totalMatches ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
              <p className="text-[11px] font-semibold uppercase tracking-wide">Match Completion</p>
              <p className="mt-1">{readiness.completedMatches}/{readiness.totalMatches} selesai</p>
            </div>
            <div className={`rounded-lg border px-3 py-2 text-sm ${qualifiers.length >= 2 ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
              <p className="text-[11px] font-semibold uppercase tracking-wide">Qualifier Preview</p>
              <p className="mt-1">{qualifiers.length} qualifier tersedia</p>
            </div>
            <div className={`rounded-lg border px-3 py-2 text-sm ${readiness.reviewConfirmed ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-amber-300 bg-amber-50 text-amber-800'}`}>
              <p className="text-[11px] font-semibold uppercase tracking-wide">Review Gate</p>
              <p className="mt-1">{readiness.reviewConfirmed ? 'Disahkan' : 'Menunggu confirmation'}</p>
            </div>
          </div>

          {qualifiers.length === 0 ? (
            <div className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
              Belum ada qualifier preview. Lengkapkan group matches dahulu.
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {qualifiers.map((qualifier) => (
                <div key={`${qualifier.pool_id}-${qualifier.participant_id}`} className="rounded-lg border bg-muted/20 px-3 py-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Seed {qualifier.qualification_seed}</p>
                  <p className="mt-1 text-sm font-semibold">{qualifier.display_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {qualifier.pool_name} - Rank {qualifier.pool_rank}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {qualifier.points} pts - {qualifier.wins}-{qualifier.losses} - diff {qualifier.score_diff}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="space-y-4">
        {standings.map((poolStanding) => (
          <Card key={poolStanding.pool.id} className="border-primary/15">
            <CardContent className="space-y-4 py-4">
              {(() => {
                const totalMatchesInPool = (poolStanding.matches || []).length;
                const completedMatchesInPool = (poolStanding.matches || []).filter((match) => String(match?.match_status || '').trim().toLowerCase() === 'completed').length;
                const canEditAssignments = !groupStageLocked && completedMatchesInPool === 0;
                const enableStandingOverride = !groupStageLocked && totalMatchesInPool > 0 && completedMatchesInPool === totalMatchesInPool;

                return (
                  <>
              {(() => {
                const poolBadge = getPoolCompletionBadge({
                  totalMatches: totalMatchesInPool,
                  completedMatches: completedMatchesInPool,
                });

                return (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{poolStanding.pool.pool_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(poolStanding.rows || []).length} players assigned - {completedMatchesInPool}/{totalMatchesInPool} matches completed
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${poolBadge.className}`}>
                    {poolBadge.label}
                  </span>
                  {poolStanding.manualOverrideActive ? (
                    <>
                      <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                        Manual rank override
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={groupStageLocked || clearStandingOverrideMutation.isPending}
                        onClick={() => handleAction(
                          () => clearStandingOverrideMutation.mutateAsync({ poolId: poolStanding.pool.id }),
                          'Manual rank override berjaya dibuang.'
                        )}
                      >
                        Clear Override
                      </Button>
                    </>
                  ) : null}
                  <span className="rounded-full border border-border bg-muted/30 px-2 py-0.5 text-xs">
                    Pool {poolStanding.pool.pool_order}
                  </span>
                </div>
              </div>
                );
              })()}

              <div className="rounded-lg border bg-muted/10">
                <div className="grid grid-cols-[36px_minmax(0,1fr)_44px_56px_44px] gap-2 border-b px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <span>#</span>
                  <span>Player</span>
                  <span className="text-right">Pts</span>
                  <span className="text-right">W-L</span>
                  <span className="text-right">Diff</span>
                </div>
                {(poolStanding.rows || []).length === 0 ? (
                  <div className="px-3 py-4 text-sm text-muted-foreground">
                    Tiada peserta diassign ke group ini lagi.
                  </div>
                ) : (
                  <div className="divide-y">
                    {poolStanding.rows.map((row) => {
                      const isQualifierRow = Number(settings.qualifiers_per_group || 0) > 0
                        && Number(row.rank || 0) <= Number(settings.qualifiers_per_group || 0);

                      return (
                      <div
                        key={row.participant_id}
                        className={`grid grid-cols-[36px_minmax(0,1fr)_44px_56px_44px] gap-2 px-3 py-2 text-sm ${
                          isQualifierRow ? 'bg-emerald-50/70' : ''
                        }`}
                      >
                        <span className="flex items-center gap-1 font-semibold">
                          {row.rank}
                          {isQualifierRow ? (
                            <span className="rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Q
                            </span>
                          ) : null}
                        </span>
                        <div className="min-w-0">
                          <span className="block truncate font-medium">{row.display_name}</span>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6"
                              disabled={
                                enableStandingOverride
                                  ? (reorderStandingMutation.isPending || row.rank === 1)
                                  : (!canEditAssignments || reorderMemberMutation.isPending || row.rank === 1)
                              }
                              onClick={() => (
                                enableStandingOverride
                                  ? handleAction(
                                    () => reorderStandingMutation.mutateAsync({
                                      poolId: poolStanding.pool.id,
                                      participantId: row.participant_id,
                                      direction: 'up',
                                    }),
                                    'Manual rank override berjaya dinaikkan.'
                                  )
                                  : handleManualGroupEdit({
                                    runner: () => reorderMemberMutation.mutateAsync({
                                      memberId: row.member_id,
                                      direction: 'up',
                                    }),
                                    successMessage: 'Susunan pemain berjaya dinaikkan.',
                                  })
                              )}
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6"
                              disabled={
                                enableStandingOverride
                                  ? (reorderStandingMutation.isPending || row.rank === (poolStanding.rows || []).length)
                                  : (!canEditAssignments || reorderMemberMutation.isPending || row.rank === (poolStanding.rows || []).length)
                              }
                              onClick={() => (
                                enableStandingOverride
                                  ? handleAction(
                                    () => reorderStandingMutation.mutateAsync({
                                      poolId: poolStanding.pool.id,
                                      participantId: row.participant_id,
                                      direction: 'down',
                                    }),
                                    'Manual rank override berjaya diturunkan.'
                                  )
                                  : handleManualGroupEdit({
                                    runner: () => reorderMemberMutation.mutateAsync({
                                      memberId: row.member_id,
                                      direction: 'down',
                                    }),
                                    successMessage: 'Susunan pemain berjaya diturunkan.',
                                  })
                              )}
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            {canEditAssignments ? (
                              <>
                                <select
                                  className="h-7 rounded-md border bg-background px-2 text-[11px]"
                                  value={moveTargets[row.member_id] || ''}
                                  disabled={moveMemberMutation.isPending}
                                  onChange={(event) => {
                                    const nextValue = event.target.value;
                                    setMoveTargets((current) => ({
                                      ...current,
                                      [row.member_id]: nextValue,
                                    }));
                                  }}
                                >
                                  <option value="">Move to...</option>
                                  {standings
                                    .filter((candidatePool) => candidatePool.pool.id !== poolStanding.pool.id)
                                    .map((candidatePool) => (
                                      <option key={candidatePool.pool.id} value={candidatePool.pool.id}>
                                        {candidatePool.pool.pool_name}
                                      </option>
                                    ))}
                                </select>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[11px]"
                                  disabled={moveMemberMutation.isPending || !moveTargets[row.member_id]}
                                  onClick={() => handleManualGroupEdit({
                                    runner: async () => {
                                      const result = await moveMemberMutation.mutateAsync({
                                        memberId: row.member_id,
                                        targetPoolId: moveTargets[row.member_id],
                                      });
                                      setMoveTargets((current) => ({
                                        ...current,
                                        [row.member_id]: '',
                                      }));
                                      return result;
                                    },
                                    successMessage: `${row.display_name} berjaya dipindahkan ke pool lain.`,
                                  })}
                                >
                                  <MoveRight className="mr-1 h-3.5 w-3.5" />
                                  Move
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </div>
                        <span className="text-right">{row.points}</span>
                        <span className="text-right">{row.wins}-{row.losses}</span>
                        <span className="text-right">{row.score_diff}</span>
                      </div>
                    );
                    })}
                  </div>
                )}
              </div>

              <details className="group rounded-lg border bg-muted/5">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Round Robin Matches</p>
                    <p className="text-sm text-muted-foreground">
                      {totalMatchesInPool} matches - {completedMatchesInPool} completed
                    </p>
                  </div>
                  <span className="text-xs font-medium text-primary group-open:hidden">Expand</span>
                  <span className="hidden text-xs font-medium text-primary group-open:inline">Collapse</span>
                </summary>

                <div className="border-t px-3 py-3">
                  {(poolStanding.matches || []).length === 0 ? (
                    <div className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
                      Belum ada group matches untuk pool ini.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {(poolStanding.matches || []).map((match) => (
                        <GroupMatchResultEditor
                          key={match.id}
                          match={{
                            ...match,
                            participant_a_name: poolStanding.rows.find((row) => row.participant_id === match.participant_a_id)?.display_name || 'TBD',
                            participant_b_name: poolStanding.rows.find((row) => row.participant_id === match.participant_b_id)?.display_name || 'TBD',
                          }}
                          matchFormatLabel={getMatchFormatDisplayLabel(settings.match_format)}
                          isSaving={saveMatchMutation.isPending && saveMatchMutation.variables?.matchId === match.id}
                          isClearing={clearMatchMutation.isPending && clearMatchMutation.variables?.matchId === match.id}
                          isLocked={groupStageLocked}
                          onSave={({ matchId, scoreA, scoreB }) => handleAction(
                            () => saveMatchMutation.mutateAsync({ matchId, scoreA, scoreB }),
                            'Result group match berjaya disimpan.'
                          )}
                          onClear={({ matchId }) => handleAction(
                            () => clearMatchMutation.mutateAsync({ matchId }),
                            'Result group match berjaya dikosongkan.'
                          )}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </details>
                  </>
                );
              })()}
            </CardContent>
          </Card>
        ))}
      </div>

      {!isLoadingPools && (pools || []).length === 0 ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            Tiada group pools lagi. Tekan <span className="font-medium text-foreground">Create Group Pools</span> untuk mula setup group stage.
          </CardContent>
        </Card>
      ) : null}

      {readiness.knockoutAlreadyGenerated ? (
        <Card className="border-primary/20">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="text-sm font-semibold">Knockout Stage Ready</p>
              <p className="text-xs text-muted-foreground">
                Qualifiers sudah dihantar ke knockout stage. Gunakan tab Bracket untuk play flow seterusnya.
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to={`/plugins/tournament/${tournamentId}`}>
                <ChevronRight className="mr-2 h-4 w-4" />
                Open Bracket
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {(isLoadingPools || isLoadingSummary) ? (
        <Card>
          <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuatkan group stage data...
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
};

export default TournamentGroupStageSection;
