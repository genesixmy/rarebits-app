import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CalendarDays, Users } from 'lucide-react';
import { getMatchFormatDisplayLabel } from '@/plugins/tournament/config/matchScoring';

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

const PublicTournamentGroupStageView = ({
  groupStage,
}) => {
  if (!groupStage?.stage?.id) {
    return (
      <Card className="border-dashed border-primary/30">
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Group stage belum tersedia untuk tontonan awam.
        </CardContent>
      </Card>
    );
  }

  const readiness = groupStage.readiness || {};
  const qualifiersPerGroup = Number(groupStage.settings?.qualifiers_per_group || 0);
  const allMatchesCompleted = Number(readiness.totalMatches || 0) > 0
    && Number(readiness.completedMatches || 0) === Number(readiness.totalMatches || 0);

  return (
    <div className="space-y-4">
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="text-base">Live Group Stage</CardTitle>
          <CardDescription>
            Paparan group stage awam. Standing dan match result dikemaskini secara read-only.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-lg border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">Groups</p>
            <p className="text-sm font-semibold">{groupStage.settings?.pool_count || groupStage.pools?.length || 0}</p>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">Qualifiers Per Group</p>
            <p className="text-sm font-semibold">{groupStage.settings?.qualifiers_per_group || 0}</p>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">Match Progress</p>
            <p className="text-sm font-semibold">{readiness.completedMatches || 0}/{readiness.totalMatches || 0}</p>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">Format</p>
            <p className="text-sm font-semibold">{getMatchFormatDisplayLabel(groupStage.settings?.match_format)}</p>
          </div>
        </CardContent>
      </Card>

      <Card className={allMatchesCompleted ? 'border-emerald-300 bg-emerald-50/70' : 'border-amber-300 bg-amber-50/70'}>
        <CardContent className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className={`font-semibold ${allMatchesCompleted ? 'text-emerald-800' : 'text-amber-800'}`}>
              {allMatchesCompleted ? 'Group stage standings are complete' : 'Group stage is still live'}
            </p>
            <p className={`${allMatchesCompleted ? 'text-emerald-700' : 'text-amber-700'}`}>
              {allMatchesCompleted
                ? 'Qualifier preview di bawah menunjukkan pemain yang sedang layak ke knockout.'
                : 'Standings dan qualifier preview akan berubah apabila result match group dikemaskini.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-white/70 bg-white/80 px-3 py-1 font-medium text-slate-700">
              {readiness.completedMatches || 0}/{readiness.totalMatches || 0} matches complete
            </span>
            <span className="rounded-full border border-white/70 bg-white/80 px-3 py-1 font-medium text-slate-700">
              Top {qualifiersPerGroup || 0} qualify per group
            </span>
          </div>
        </CardContent>
      </Card>

      {Array.isArray(groupStage.qualifiers) && groupStage.qualifiers.length > 0 ? (
        <Card className="border-primary/20">
          <CardHeader>
            <CardTitle className="text-base">Qualifier Preview</CardTitle>
            <CardDescription>
              Paparan qualifier semasa berdasarkan standing group terkini.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {groupStage.qualifiers.map((qualifier) => (
              <div key={`${qualifier.pool_id}-${qualifier.participant_id}`} className="rounded-xl border bg-muted/20 px-4 py-3 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Qualifier Seed {qualifier.qualification_seed}
                    </p>
                    <p className="mt-1 text-sm font-semibold">{qualifier.display_name}</p>
                  </div>
                  <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    Q
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full border bg-white/80 px-2 py-1 text-slate-700">
                    {qualifier.pool_name}
                  </span>
                  <span className="rounded-full border bg-white/80 px-2 py-1 text-slate-700">
                    Rank {qualifier.pool_rank}
                  </span>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  {qualifier.points} pts - {qualifier.wins}-{qualifier.losses} - diff {qualifier.score_diff}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-4">
        {(groupStage.standings || []).map((poolStanding) => (
          <Card key={poolStanding.pool.id} className="border-primary/15">
            <CardContent className="space-y-4 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{poolStanding.pool.pool_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(poolStanding.rows || []).length} players - {(poolStanding.matches || []).filter((match) => String(match?.match_status || '').trim().toLowerCase() === 'completed').length}/{(poolStanding.matches || []).length} matches completed
                  </p>
                </div>
                {poolStanding.manualOverrideActive ? (
                  <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                    Manual rank override
                  </span>
                ) : null}
              </div>

              <div className="overflow-hidden rounded-lg border bg-muted/10">
                <div className="overflow-x-auto">
                  <div className="min-w-[360px]">
                    <div className="grid grid-cols-[44px_minmax(0,1fr)_56px_64px_56px] gap-2 border-b px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <span>Rank</span>
                      <span>Player</span>
                      <span className="text-right">Pts</span>
                      <span className="text-right">W-L</span>
                      <span className="text-right">Diff</span>
                    </div>
                    <div className="divide-y">
                  {(poolStanding.rows || []).map((row) => (
                      <div
                        key={row.participant_id}
                        className={`grid grid-cols-[44px_minmax(0,1fr)_56px_64px_56px] gap-2 px-3 py-2 text-sm ${
                          qualifiersPerGroup > 0 && row.rank <= qualifiersPerGroup ? 'bg-emerald-50/70' : ''
                        }`}
                      >
                        <span className="flex items-center gap-2 font-semibold">
                          {row.rank}
                          {qualifiersPerGroup > 0 && row.rank <= qualifiersPerGroup ? (
                            <span className="rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Q
                            </span>
                          ) : null}
                        </span>
                        <span className="truncate font-medium">{row.display_name}</span>
                        <span className="text-right">{row.points}</span>
                        <span className="text-right">{row.wins}-{row.losses}</span>
                        <span className="text-right">{row.score_diff}</span>
                      </div>
                  ))}
                    </div>
                  </div>
                </div>
              </div>

              <details className="group rounded-lg border bg-muted/5">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pool Matches</p>
                    <p className="text-sm text-muted-foreground">
                      {(poolStanding.matches || []).length} matches
                    </p>
                  </div>
                  <span className="text-xs font-medium text-primary group-open:hidden">Expand</span>
                  <span className="hidden text-xs font-medium text-primary group-open:inline">Collapse</span>
                </summary>
                <div className="space-y-2 border-t px-3 py-3">
                  {(poolStanding.matches || []).map((match) => {
                    const playerA = (poolStanding.rows || []).find((row) => row.participant_id === match.participant_a_id)?.display_name || 'TBD';
                    const playerB = (poolStanding.rows || []).find((row) => row.participant_id === match.participant_b_id)?.display_name || 'TBD';
                    const winnerName = match.winner_participant_id
                      ? ((poolStanding.rows || []).find((row) => row.participant_id === match.winner_participant_id)?.display_name || '-')
                      : '-';

                    return (
                      <div key={match.id} className="rounded-lg border bg-background px-3 py-3 shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold">Round {match.round_index} - Match {match.match_index}</p>
                          <span className="rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-wide">
                            {String(match.match_status || 'pending').replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="mt-3 space-y-2">
                          <div className={`grid gap-2 rounded-lg border px-3 py-2 sm:grid-cols-[minmax(0,1fr)_64px] ${
                            winnerName === playerA ? 'border-emerald-300 bg-emerald-50/70' : 'bg-muted/20'
                          }`}>
                            <div>
                              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Slot A</p>
                              <p className="mt-1 font-medium">{playerA}</p>
                            </div>
                            <div className="flex items-center justify-end">
                              <span className="rounded-md border bg-background px-2 py-1 text-xs font-semibold">{match.score_a ?? '-'}</span>
                            </div>
                          </div>
                          <div className={`grid gap-2 rounded-lg border px-3 py-2 sm:grid-cols-[minmax(0,1fr)_64px] ${
                            winnerName === playerB ? 'border-emerald-300 bg-emerald-50/70' : 'bg-muted/20'
                          }`}>
                            <div>
                              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Slot B</p>
                              <p className="mt-1 font-medium">{playerB}</p>
                            </div>
                            <div className="flex items-center justify-end">
                              <span className="rounded-md border bg-background px-2 py-1 text-xs font-semibold">{match.score_b ?? '-'}</span>
                            </div>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3.5 w-3.5" />
                            Winner: {winnerName}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="h-3.5 w-3.5" />
                            {formatDateLabel(match.completed_at)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default PublicTournamentGroupStageView;
