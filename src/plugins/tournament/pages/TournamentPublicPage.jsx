import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { usePublicTournamentView } from '@/plugins/tournament/hooks/useTournamentPlugin';
import { buildVisualBracketRounds } from '@/plugins/tournament/config/bracketVisualModel';
import { getMatchFormatDisplayLabel } from '@/plugins/tournament/config/matchScoring';
import { getBracketTypeLabel } from '@/plugins/tournament/config/tournamentTemplates';
import { TOURNAMENT_STAGE_TYPE, getTournamentStageTypeLabel } from '@/plugins/tournament/config/tournamentStages';
import { CalendarDays, Loader2, MapPin, Users } from 'lucide-react';
import SingleEliminationBracketView from '@/plugins/tournament/components/bracket/SingleEliminationBracketView';
import PublicTournamentGroupStageView from '@/plugins/tournament/components/groups/PublicTournamentGroupStageView';

const statusClassMap = {
  ongoing: 'border-amber-300 bg-amber-50 text-amber-700',
  completed: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  unavailable: 'border-slate-300 bg-slate-100 text-slate-700',
};

const stageMetaMap = {
  [TOURNAMENT_STAGE_TYPE.GROUP_STAGE]: {
    eyebrow: 'Stage 1',
    description: 'Standings, pool matches, dan qualifier preview semasa.',
  },
  [TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION]: {
    eyebrow: 'Stage 2',
    description: 'Bracket knockout read-only untuk tontonan penonton.',
  },
};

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

const TournamentPublicPage = () => {
  const { publicCode } = useParams();
  const {
    data: viewModel,
    isLoading,
    isError,
    error,
  } = usePublicTournamentView({ publicCode });

  const tournament = viewModel?.tournament || null;
  const displayRun = viewModel?.displayRun || null;
  const summary = viewModel?.summary || null;
  const groupedRounds = viewModel?.groupedRounds || [];
  const visualRounds = buildVisualBracketRounds({
    groupedRounds,
    totalRounds: Number(displayRun?.total_rounds || 0),
  });
  const displayStatus = viewModel?.displayStatus || 'unavailable';
  const statusClass = statusClassMap[displayStatus] || statusClassMap.unavailable;
  const championName = summary?.championName || displayRun?.champion_name || null;
  const isCompleted = displayStatus === 'completed';
  const stageOptions = useMemo(() => {
    const options = [];
    if (viewModel?.groupStage?.stage?.id) {
      options.push({
        key: TOURNAMENT_STAGE_TYPE.GROUP_STAGE,
        label: viewModel.groupStage.stage.name || getTournamentStageTypeLabel(TOURNAMENT_STAGE_TYPE.GROUP_STAGE),
      });
    }
    if (displayRun?.id) {
      options.push({
        key: TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION,
        label: getTournamentStageTypeLabel(TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION),
      });
    }
    return options;
  }, [displayRun?.id, viewModel?.groupStage?.stage?.id, viewModel?.groupStage?.stage?.name]);
  const [selectedStageKey, setSelectedStageKey] = useState(null);

  useEffect(() => {
    const nextDefault = viewModel?.defaultStageKey || stageOptions[0]?.key || null;
    setSelectedStageKey((current) => {
      if (current && stageOptions.some((option) => option.key === current)) return current;
      return nextDefault;
    });
  }, [stageOptions, viewModel?.defaultStageKey]);

  const isGroupStageSelected = selectedStageKey === TOURNAMENT_STAGE_TYPE.GROUP_STAGE;
  const isKnockoutSelected = selectedStageKey === TOURNAMENT_STAGE_TYPE.SINGLE_ELIMINATION;
  const selectedStageMeta = stageMetaMap[selectedStageKey] || null;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 p-4 md:p-8">
        <div className="mx-auto max-w-6xl">
          <Card>
            <CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading tournament spectator view...
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-screen bg-slate-50 p-4 md:p-8">
        <div className="mx-auto max-w-6xl space-y-4">
          <Card className="border-rose-300">
            <CardContent className="py-8 text-sm text-rose-700">
              Failed to load public tournament view. {error?.message || 'Please retry later.'}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (!viewModel?.found) {
    return (
      <div className="min-h-screen bg-slate-50 p-4 md:p-8">
        <div className="mx-auto max-w-6xl space-y-4">
          <Card className="border-dashed border-primary/30">
            <CardContent className="space-y-2 py-10 text-center">
              <p className="text-base font-semibold">Tournament tidak ditemui</p>
              <p className="text-sm text-muted-foreground">
                Public link tidak sah atau sudah tidak tersedia.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }



  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">RareBits Tournament Spectator</p>
            <h1 className="text-xl font-bold">{tournament?.name || 'Tournament'}</h1>
            {selectedStageMeta ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {selectedStageMeta.eyebrow}: {selectedStageMeta.description}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {selectedStageKey ? (
              <span className="rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-semibold text-primary">
                {getTournamentStageTypeLabel(selectedStageKey)}
              </span>
            ) : null}
            <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusClass}`}>
              {displayStatus.toUpperCase()}
            </span>
          </div>
        </div>

        <Card className="border-primary/20">
          <CardContent className="grid gap-2 py-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Format</p>
              <p className="text-sm font-semibold">
                {tournament?.stage_flow === 'group_to_single_elimination'
                  ? 'Group Stage + Single Elimination'
                  : getBracketTypeLabel(tournament?.bracket_type)}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Match Format</p>
              <p className="text-sm font-semibold">{getMatchFormatDisplayLabel(tournament?.match_format)}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Event Date</p>
              <p className="inline-flex items-center gap-1 text-sm font-semibold">
                <CalendarDays className="h-3.5 w-3.5 text-primary" />
                {formatDateLabel(tournament?.event_date)}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Venue</p>
              <p className="inline-flex items-center gap-1 text-sm font-semibold">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                {tournament?.venue || '-'}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Participants</p>
              <p className="inline-flex items-center gap-1 text-sm font-semibold">
                <Users className="h-3.5 w-3.5 text-primary" />
                {summary?.participantCount ?? displayRun?.participant_count ?? tournament?.max_players ?? '-'}
              </p>
            </div>
          </CardContent>
        </Card>

        {stageOptions.length > 1 ? (
          <Card className="border-primary/20">
            <CardHeader className="pb-0">
              <CardTitle className="text-base">Live Stage</CardTitle>
              <CardDescription>
                Tukar paparan antara group stage dan knockout tanpa akses organizer.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 py-4 sm:grid-cols-2">
              {stageOptions.map((option) => {
                const isActive = selectedStageKey === option.key;
                const stageMeta = stageMetaMap[option.key];
                return (
                  <Button
                    key={option.key}
                    type="button"
                    variant={isActive ? 'default' : 'outline'}
                    className={`h-auto justify-start px-4 py-4 text-left ${isActive ? 'brand-gradient brand-gradient-hover text-white' : ''}`}
                    onClick={() => setSelectedStageKey(option.key)}
                  >
                    <span className="flex flex-col items-start gap-1">
                      <span className={`text-[11px] font-semibold uppercase tracking-wide ${isActive ? 'text-white/80' : 'text-muted-foreground'}`}>
                        {stageMeta?.eyebrow || 'Stage'}
                      </span>
                      <span className="text-sm font-semibold">{option.label}</span>
                      <span className={`text-xs ${isActive ? 'text-white/85' : 'text-muted-foreground'}`}>
                        {stageMeta?.description}
                      </span>
                    </span>
                  </Button>
                );
              })}
            </CardContent>
          </Card>
        ) : null}

        {isGroupStageSelected && displayRun ? (
          <Card className="border-sky-200 bg-sky-50/70">
            <CardContent className="py-3 text-sm text-sky-800">
              Group stage masih dipaparkan untuk rujukan. Bracket knockout juga sudah tersedia untuk tontonan.
            </CardContent>
          </Card>
        ) : null}

        {isKnockoutSelected && viewModel.groupStage?.stage?.id ? (
          <Card className="border-primary/20 bg-primary/5">
            <CardContent className="py-3 text-sm text-primary">
              Knockout bracket sedang dipaparkan. Untuk semak ranking pool dan qualifier, tukar semula ke Group Stage.
            </CardContent>
          </Card>
        ) : null}

        {isCompleted ? (
          <Card className="border-emerald-300 bg-emerald-50/60">
            <CardContent className="grid gap-2 py-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border bg-white/80 p-3">
                <p className="text-xs text-muted-foreground">Champion</p>
                <p className="text-sm font-semibold">{championName || '-'}</p>
              </div>
              <div className="rounded-lg border bg-white/80 p-3">
                <p className="text-xs text-muted-foreground">Runner-up</p>
                <p className="text-sm font-semibold">
                  {(() => {
                    const finalMatch = summary?.finalMatch;
                    if (!finalMatch?.winner_participant_name) return '-';
                    if (finalMatch.winner_participant_name === finalMatch.participant_a_name) {
                      return finalMatch.participant_b_name || '-';
                    }
                    if (finalMatch.winner_participant_name === finalMatch.participant_b_name) {
                      return finalMatch.participant_a_name || '-';
                    }
                    return '-';
                  })()}
                </p>
              </div>
              <div className="rounded-lg border bg-white/80 p-3">
                <p className="text-xs text-muted-foreground">Progress</p>
                <p className="text-sm font-semibold">{summary?.progressLabel || '-'}</p>
              </div>
              <div className="rounded-lg border bg-white/80 p-3">
                <p className="text-xs text-muted-foreground">Completed At</p>
                <p className="text-sm font-semibold">{formatDateLabel(summary?.completedAt || displayRun?.completed_at)}</p>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {isGroupStageSelected ? (
          <PublicTournamentGroupStageView groupStage={viewModel.groupStage} />
        ) : !displayRun ? (
          <Card className="border-dashed border-primary/30">
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Bracket belum tersedia untuk tontonan awam.
            </CardContent>
          </Card>
        ) : !isKnockoutSelected ? null : !viewModel.supportedBracket ? (
          <Card className="border-amber-300">
            <CardContent className="py-6 text-sm text-amber-700">
              Public bracket view currently supports Single Elimination only.
            </CardContent>
          </Card>
        ) : groupedRounds.length === 0 ? (
          <Card className="border-dashed border-primary/30">
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Bracket structure belum dijana.
            </CardContent>
          </Card>
        ) : (
          <Card className="border-primary/20">
            <CardHeader>
              <CardTitle className="text-base">Live Bracket (Read-Only)</CardTitle>
              <CardDescription>
                Paparan bracket awam. Tiada tindakan edit dibenarkan.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <SingleEliminationBracketView
                rounds={visualRounds}
                totalRounds={Number(displayRun.total_rounds || 0)}
                mode="readonly"
                isFinalized={isCompleted}
              />
            </CardContent>
          </Card>
        )}

        <div className="flex items-center justify-between gap-2 border-t pt-3">
          <p className="text-xs text-muted-foreground">
            Auto refresh setiap 15 saat.
          </p>
          <Button asChild size="sm" variant="outline">
            <Link to="/">Go to RareBits</Link>
          </Button>
        </div>
      </div>
    </div>
  );
};

export default TournamentPublicPage;
