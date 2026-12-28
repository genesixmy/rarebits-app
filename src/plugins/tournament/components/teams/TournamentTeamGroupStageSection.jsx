import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  useAutoAssignTournamentTeamGroupPools,
  useBootstrapTournamentTeamGroupPools,
  useClearTournamentTeamGroupAssignments,
  useClearTournamentTeamGroupMatchResult,
  useClearTournamentTeamGroupStandingOverride,
  useConfirmTournamentTeamGroupQualificationReview,
  useCreateTeamKnockoutFromGroupStage,
  useGenerateTournamentTeamGroupMatches,
  useMoveTournamentTeamGroupPoolMember,
  useReorderTournamentTeamGroupPoolMember,
  useReorderTournamentTeamGroupStandingOverride,
  useResetTournamentTeamGroupQualificationReview,
  useSaveTournamentTeamGroupMatchResult,
  useTournamentTeamGroupStageSummary,
} from '@/plugins/tournament/hooks/useTournamentPlugin';
import { getMatchFormatDisplayLabel, validateMatchScore } from '@/plugins/tournament/config/matchScoring';
import { getTournamentStageStatusLabel, getTournamentStageTypeLabel } from '@/plugins/tournament/config/tournamentStages';
import { ArrowDown, ArrowUp, CalendarDays, Loader2, MoveRight, Shuffle, Swords, Trophy, Users, XCircle } from 'lucide-react';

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

const getPoolCompletionBadge = ({ totalMatches, completedMatches }) => {
  if (totalMatches === 0) {
    return { label: 'Setup', className: 'border-slate-300 bg-slate-100 text-slate-700' };
  }
  if (completedMatches >= totalMatches) {
    return { label: 'Pool Complete', className: 'border-emerald-300 bg-emerald-50 text-emerald-700' };
  }
  return { label: 'In Progress', className: 'border-amber-300 bg-amber-50 text-amber-700' };
};

const TeamGroupMatchResultEditor = ({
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
      onSave({ matchId: match.id, scoreA, scoreB });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [currentDraftSignature, match?.id, onSave, scoreA, scoreB, shouldAutoSave]);

  const helperText = isLocked
    ? 'Team group stage dikunci selepas knockout stage dijana.'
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
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Team A</p>
          <p className="truncate text-sm font-semibold">{match.team_a_name || 'TBD'}</p>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Score A</label>
          <Input type="number" min="0" value={scoreA} disabled={!canEdit || isSaving || isClearing} onChange={(event) => setScoreA(event.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Score B</label>
          <Input type="number" min="0" value={scoreB} disabled={!canEdit || isSaving || isClearing} onChange={(event) => setScoreB(event.target.value)} />
        </div>
        <div className="rounded-lg border bg-muted/20 px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Team B</p>
          <p className="truncate text-sm font-semibold">{match.team_b_name || 'TBD'}</p>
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
            onClick={() => onSave({ matchId: match.id, scoreA, scoreB })}
          >
            {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save Now
          </Button>
        </div>
      </div>
    </div>
  );
};

const TournamentTeamGroupStageSection = ({ tournament, tournamentId, userId, groupStage }) => {
  const {
    data: groupSummary,
    isLoading,
    isError,
    error,
  } = useTournamentTeamGroupStageSummary({
    tournamentId,
    stageId: groupStage?.id,
    userId,
    enabled: Boolean(groupStage?.id),
  });

  const bootstrapPoolsMutation = useBootstrapTournamentTeamGroupPools({ tournamentId, stageId: groupStage?.id, userId });
  const autoAssignMutation = useAutoAssignTournamentTeamGroupPools({ tournamentId, stageId: groupStage?.id, userId });
  const clearAssignmentsMutation = useClearTournamentTeamGroupAssignments({ tournamentId, stageId: groupStage?.id, userId });
  const generateMatchesMutation = useGenerateTournamentTeamGroupMatches({ tournamentId, stageId: groupStage?.id, userId });
  const moveMemberMutation = useMoveTournamentTeamGroupPoolMember({ tournamentId, stageId: groupStage?.id, userId });
  const reorderMemberMutation = useReorderTournamentTeamGroupPoolMember({ tournamentId, stageId: groupStage?.id, userId });
  const reorderStandingMutation = useReorderTournamentTeamGroupStandingOverride({ tournamentId, stageId: groupStage?.id, userId });
  const clearStandingOverrideMutation = useClearTournamentTeamGroupStandingOverride({ tournamentId, stageId: groupStage?.id, userId });
  const confirmReviewMutation = useConfirmTournamentTeamGroupQualificationReview({ tournamentId, stageId: groupStage?.id, userId });
  const resetReviewMutation = useResetTournamentTeamGroupQualificationReview({ tournamentId, stageId: groupStage?.id, userId });
  const saveMatchMutation = useSaveTournamentTeamGroupMatchResult({ tournamentId, stageId: groupStage?.id, userId });
  const clearMatchMutation = useClearTournamentTeamGroupMatchResult({ tournamentId, stageId: groupStage?.id, userId });
  const createKnockoutMutation = useCreateTeamKnockoutFromGroupStage({ tournamentId, stageId: groupStage?.id, userId });

  const [moveTargets, setMoveTargets] = useState({});
  const [expandedPools, setExpandedPools] = useState({});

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
    message: 'Team group summary belum tersedia.',
    errors: [],
    knockoutAlreadyGenerated: false,
    reviewConfirmed: false,
  };
  const groupStageLocked = Boolean(readiness.knockoutAlreadyGenerated);
  const isMutating = bootstrapPoolsMutation.isPending
    || autoAssignMutation.isPending
    || clearAssignmentsMutation.isPending
    || generateMatchesMutation.isPending
    || moveMemberMutation.isPending
    || reorderMemberMutation.isPending
    || reorderStandingMutation.isPending
    || clearStandingOverrideMutation.isPending
    || confirmReviewMutation.isPending
    || resetReviewMutation.isPending
    || saveMatchMutation.isPending
    || clearMatchMutation.isPending
    || createKnockoutMutation.isPending;

  const handleAction = async (runner, successMessage) => {
    try {
      await runner();
      toast.success(successMessage);
    } catch (actionError) {
      toast.error(actionError?.message || 'Operasi team group stage gagal.');
    }
  };

  const handleManualGroupEdit = async ({ runner, successMessage }) => {
    try {
      const result = await runner();
      const resetSuffix = Number(result?.resetCount || 0) > 0
        ? ' Jadual team group match sedia ada dikosongkan; jana semula round robin selepas semak assignment.'
        : '';
      toast.success(`${successMessage}${resetSuffix}`);
    } catch (actionError) {
      toast.error(actionError?.message || 'Kemaskini team group assignment gagal.');
    }
  };

  const togglePool = (poolId) => {
    setExpandedPools((prev) => ({
      ...prev,
      [poolId]: !prev?.[poolId],
    }));
  };

  if (!groupStage?.id) {
    return (
      <Card className="border-primary/20">
        <CardContent className="py-6 text-sm text-muted-foreground">
          Tournament team ini belum mempunyai group stage.
        </CardContent>
      </Card>
    );
  }

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuatkan team group stage...
        </CardContent>
      </Card>
    );
  }

  if (isError) {
    return (
      <Card className="border-rose-300">
        <CardContent className="py-6 text-sm text-rose-700">
          Gagal memuatkan team group stage. {error?.message || 'Sila cuba semula.'}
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
                Team group stage kini menyokong auto assignment, round robin team matches, derived standings, qualification review, dan handoff ke knockout team bracket.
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
            <Button type="button" variant="outline" onClick={() => handleAction(() => bootstrapPoolsMutation.mutateAsync(), 'Group pools team tersedia.')} disabled={isMutating || groupStageLocked}>
              <Users className="mr-2 h-4 w-4" />
              Create Group Pools
            </Button>
            <Button type="button" variant="outline" onClick={() => handleAction(() => autoAssignMutation.mutateAsync(), 'Team berjaya diagih ke group.')} disabled={isMutating || groupStageLocked}>
              <Shuffle className="mr-2 h-4 w-4" />
              Auto Assign Teams
            </Button>
            <Button type="button" variant="outline" onClick={() => handleAction(() => clearAssignmentsMutation.mutateAsync(), 'Assignment team group dikosongkan.')} disabled={isMutating || groupStageLocked}>
              <XCircle className="mr-2 h-4 w-4" />
              Clear Assignments
            </Button>
            <Button type="button" className="brand-gradient brand-gradient-hover text-white" onClick={() => handleAction(() => generateMatchesMutation.mutateAsync(), 'Team round robin matches berjaya dijana.')} disabled={isMutating || groupStageLocked}>
              <Swords className="mr-2 h-4 w-4" />
              Generate Round Robin Matches
            </Button>
          </div>

          <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {groupStageLocked
              ? 'Team group stage dikunci kerana knockout team bracket sudah dijana. Teruskan workflow di tab Bracket.'
              : 'Manual move atau reseed team akan reset jadual team group match yang belum selesai. Result yang sudah completed akan block perubahan ini.'}
          </div>
        </CardContent>
      </Card>

      <Card className="border-primary/20">
        <CardContent className="space-y-4 py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Qualification Preview</p>
              <p className="text-xs text-muted-foreground">
                Lengkapkan semua team group matches sebelum jana knockout stage.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!groupStageLocked ? (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => handleAction(() => resetReviewMutation.mutateAsync(), 'Qualification review team direset.')} disabled={isMutating || !readiness.reviewConfirmed}>
                    Review required
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => handleAction(() => confirmReviewMutation.mutateAsync(), 'Qualification review team disahkan.')} disabled={isMutating || !readiness.canGenerateKnockout || readiness.reviewConfirmed}>
                    Confirm Review
                  </Button>
                  <Button type="button" size="sm" className="brand-gradient brand-gradient-hover text-white" onClick={() => handleAction(() => createKnockoutMutation.mutateAsync(), 'Knockout stage team berjaya dijana.')} disabled={isMutating || !readiness.canGenerateKnockout || !readiness.reviewConfirmed}>
                    <Trophy className="mr-2 h-4 w-4" />
                    Generate Knockout Stage
                  </Button>
                </>
              ) : null}
            </div>
          </div>

          <div className="grid gap-3 xl:grid-cols-3">
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Match Completion</p>
              <p className="mt-1 text-sm font-semibold">{readiness.completedMatches}/{readiness.totalMatches} selesai</p>
            </div>
            <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-emerald-800">
              <p className="text-xs uppercase tracking-wide">Qualifier Preview</p>
              <p className="mt-1 text-sm font-semibold">{qualifiers.length} qualifier tersedia</p>
            </div>
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-800">
              <p className="text-xs uppercase tracking-wide">Review Gate</p>
              <p className="mt-1 text-sm font-semibold">
                {groupStageLocked ? 'Knockout stage team sudah dijana.' : readiness.reviewConfirmed ? 'Confirmed' : 'Menunggu confirmation'}
              </p>
            </div>
          </div>

          {qualifiers.length > 0 ? (
            <div className="grid gap-3 xl:grid-cols-4">
              {qualifiers.map((qualifier) => (
                <div key={`${qualifier.qualification_seed}-${qualifier.team_id}`} className="rounded-lg border bg-background p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Seed {qualifier.qualification_seed}</p>
                  <p className="mt-1 text-sm font-semibold">{qualifier.team_name}</p>
                  <p className="text-xs text-muted-foreground">{qualifier.pool_name} - Rank {qualifier.pool_rank}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{qualifier.points} pts · {qualifier.wins}-{qualifier.losses} · diff {qualifier.score_diff}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed px-4 py-4 text-sm text-muted-foreground">
              Belum ada qualifier team. Lengkapkan setup pools, assignment, dan semua result group match dahulu.
            </div>
          )}
        </CardContent>
      </Card>

      {standings.map((poolStanding) => {
        const pool = poolStanding.pool;
        const poolMatches = Array.isArray(poolStanding.matches) ? poolStanding.matches : [];
        const completedMatches = poolMatches.filter((match) => String(match?.match_status || '').trim().toLowerCase() === 'completed').length;
        const completionBadge = getPoolCompletionBadge({ totalMatches: poolMatches.length, completedMatches });
        const isExpanded = Boolean(expandedPools?.[pool.id]);
        const availableTargetPools = standings.filter((entry) => entry.pool?.id && entry.pool.id !== pool.id).map((entry) => entry.pool);

        return (
          <Card key={pool.id} className="border-primary/20">
            <CardContent className="space-y-4 py-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">{pool.pool_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(poolStanding.rows || []).length} teams assigned · {completedMatches}/{poolMatches.length} matches completed
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className={`rounded-full border px-2.5 py-1 font-medium ${completionBadge.className}`}>
                    {completionBadge.label}
                  </span>
                  <span className="rounded-full border border-border bg-background px-2.5 py-1 text-muted-foreground">
                    Pool {pool.pool_order}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <table className="min-w-full text-sm">
                  <thead className="bg-muted/30 text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">#</th>
                      <th className="px-3 py-2 text-left">Team</th>
                      <th className="px-3 py-2 text-right">PTS</th>
                      <th className="px-3 py-2 text-right">W-L</th>
                      <th className="px-3 py-2 text-right">DIFF</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(poolStanding.rows || []).map((row) => {
                      const isQualifier = row.rank <= Number(settings.qualifiers_per_group || 0);
                      return (
                        <tr key={row.team_id} className={isQualifier ? 'bg-emerald-50/70' : 'bg-white'}>
                          <td className="px-3 py-2 align-top text-sm font-semibold">
                            <div className="flex items-center gap-2">
                              <span>{row.rank}</span>
                              {isQualifier ? <span className="rounded-full border border-emerald-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">Q</span> : null}
                            </div>
                          </td>
                          <td className="px-3 py-2 align-top">
                            <div className="space-y-2">
                              <div>
                                <p className="font-semibold">{row.team_name}</p>
                                <p className="text-xs text-muted-foreground">Seed #{row.seed_number ?? '-'} · {row.roster_count || 0}/5 roster</p>
                              </div>
                              {!groupStageLocked ? (
                                <div className="flex flex-wrap items-center gap-2">
                                  <select
                                    className="h-8 rounded-md border bg-background px-2 text-xs"
                                    value={moveTargets?.[row.member_id] || ''}
                                    onChange={(event) => setMoveTargets((prev) => ({ ...prev, [row.member_id]: event.target.value }))}
                                    disabled={isMutating || availableTargetPools.length === 0}
                                  >
                                    <option value="">Move to...</option>
                                    {availableTargetPools.map((targetPool) => (
                                      <option key={targetPool.id} value={targetPool.id}>{targetPool.pool_name}</option>
                                    ))}
                                  </select>
                                  <Button type="button" size="sm" variant="outline" disabled={isMutating || !moveTargets?.[row.member_id]} onClick={() => handleManualGroupEdit({
                                    runner: () => moveMemberMutation.mutateAsync({ memberId: row.member_id, targetPoolId: moveTargets[row.member_id] }),
                                    successMessage: `${row.team_name} dipindahkan ke pool baharu.`,
                                  })}>
                                    <MoveRight className="mr-2 h-4 w-4" />
                                    Move
                                  </Button>
                                  <Button type="button" size="icon" variant="outline" className="h-8 w-8" disabled={isMutating || row.rank === 1} onClick={() => handleManualGroupEdit({
                                    runner: () => reorderMemberMutation.mutateAsync({ memberId: row.member_id, direction: 'up' }),
                                    successMessage: `${row.team_name} dinaikkan dalam seed pool.`,
                                  })}>
                                    <ArrowUp className="h-4 w-4" />
                                  </Button>
                                  <Button type="button" size="icon" variant="outline" className="h-8 w-8" disabled={isMutating || row.rank === (poolStanding.rows || []).length} onClick={() => handleManualGroupEdit({
                                    runner: () => reorderMemberMutation.mutateAsync({ memberId: row.member_id, direction: 'down' }),
                                    successMessage: `${row.team_name} diturunkan dalam seed pool.`,
                                  })}>
                                    <ArrowDown className="h-4 w-4" />
                                  </Button>
                                </div>
                              ) : null}
                              {poolMatches.length > 0 && !groupStageLocked ? (
                                <div className="flex flex-wrap items-center gap-2">
                                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={isMutating || row.rank === 1} onClick={() => handleAction(() => reorderStandingMutation.mutateAsync({ poolId: pool.id, teamId: row.team_id, direction: 'up' }), `${row.team_name} dinaikkan dalam standing override.`)}>
                                    <ArrowUp className="h-4 w-4" />
                                  </Button>
                                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={isMutating || row.rank === (poolStanding.rows || []).length} onClick={() => handleAction(() => reorderStandingMutation.mutateAsync({ poolId: pool.id, teamId: row.team_id, direction: 'down' }), `${row.team_name} diturunkan dalam standing override.`)}>
                                    <ArrowDown className="h-4 w-4" />
                                  </Button>
                                  {poolStanding.manualOverrideActive ? (
                                    <Button type="button" size="sm" variant="ghost" disabled={isMutating} onClick={() => handleAction(() => clearStandingOverrideMutation.mutateAsync({ poolId: pool.id }), `Standing override untuk ${pool.pool_name} dipulihkan.`)}>
                                      Clear Override
                                    </Button>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right align-top">{row.points}</td>
                          <td className="px-3 py-2 text-right align-top">{row.wins}-{row.losses}</td>
                          <td className="px-3 py-2 text-right align-top">{row.score_diff}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="rounded-lg border bg-muted/10">
                <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left" onClick={() => togglePool(pool.id)}>
                  <div>
                    <p className="text-sm font-semibold">Round Robin Matches</p>
                    <p className="text-xs text-muted-foreground">{poolMatches.length} matches · {completedMatches} completed</p>
                  </div>
                  <span className="text-xs font-medium text-primary">{isExpanded ? 'Collapse' : 'Expand'}</span>
                </button>
                {isExpanded ? (
                  <div className="space-y-3 border-t px-4 py-4">
                    {poolMatches.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Belum ada team group matches untuk pool ini.</p>
                    ) : (
                      poolMatches.map((match) => (
                        <TeamGroupMatchResultEditor
                          key={match.id}
                          match={match}
                          matchFormatLabel={settings.match_format}
                          onSave={({ matchId, scoreA, scoreB }) => handleAction(() => saveMatchMutation.mutateAsync({ matchId, scoreA, scoreB }), 'Team group result berjaya disimpan.')}
                          onClear={({ matchId }) => handleAction(() => clearMatchMutation.mutateAsync({ matchId }), 'Team group result berjaya direset.')}
                          isSaving={saveMatchMutation.isPending}
                          isClearing={clearMatchMutation.isPending}
                          isLocked={groupStageLocked}
                        />
                      ))
                    )}
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
};

export default TournamentTeamGroupStageSection;
