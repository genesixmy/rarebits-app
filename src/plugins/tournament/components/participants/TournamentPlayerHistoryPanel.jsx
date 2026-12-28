import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import TournamentPlayerDateFilterBar from '@/plugins/tournament/components/participants/TournamentPlayerDateFilterBar';
import { filterTournamentPlayerHistoryByDateFilter } from '@/plugins/tournament/config/playerDateFilters.js';
import { buildTournamentPlayerSummary } from '@/plugins/tournament/config/playerProfileSummary';
import { getBracketTypeLabel } from '@/plugins/tournament/config/tournamentTemplates';
import { CalendarDays, ChevronRight, ExternalLink, Loader2, MapPin, Trophy } from 'lucide-react';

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

const resultBadgeClassMap = {
  Champion: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  Ongoing: 'border-amber-300 bg-amber-50 text-amber-700',
  Completed: 'border-slate-300 bg-slate-100 text-slate-700',
  Draft: 'border-slate-300 bg-slate-100 text-slate-700',
  Cancelled: 'border-rose-300 bg-rose-50 text-rose-700',
};

const TournamentPlayerHistoryPanel = ({
  profile,
  history = [],
  isLoading = false,
  isError = false,
  error = null,
  dateFilter = 'all',
  onDateFilterChange,
}) => {
  const filteredHistory = useMemo(() => filterTournamentPlayerHistoryByDateFilter({
    history,
    dateFilter,
  }), [dateFilter, history]);
  const summary = useMemo(() => buildTournamentPlayerSummary({ history: filteredHistory, profile }), [filteredHistory, profile]);

  return (
    <Card className="border-primary/20">
      <CardHeader className="space-y-1 pb-2.5">
        <CardTitle className="text-base">Participation History</CardTitle>
        <CardDescription>
          Sejarah join tournament berdasarkan snapshot participant yang dipautkan ke registry pemain.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        <TournamentPlayerDateFilterBar
          value={dateFilter}
          onChange={onDateFilterChange}
          label="History Range"
        />

        {!profile ? (
          <div className="py-10 text-sm text-muted-foreground">
            Pilih rekod pemain untuk melihat history.
          </div>
        ) : isLoading ? (
          <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuatkan sejarah penyertaan...
          </div>
        ) : isError ? (
          <div className="py-10 text-sm text-rose-700">
            Gagal memuatkan sejarah penyertaan. {error?.message || 'Sila cuba semula.'}
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="py-10 text-sm text-muted-foreground">
            Tiada rekod penyertaan untuk julat masa yang dipilih.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <div className="min-w-0 rounded-lg border bg-muted/10 p-2.5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Total Records</p>
                <p className="mt-1 text-lg font-semibold leading-none">{summary.totalJoined}</p>
              </div>
              <div className="min-w-0 rounded-lg border bg-muted/10 p-2.5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Champion Finishes</p>
                <p className="mt-1 text-lg font-semibold leading-none">{summary.championCount}</p>
              </div>
              <div className="min-w-0 rounded-lg border bg-muted/10 p-2.5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Latest Result</p>
                <p className="mt-1 text-sm font-semibold leading-5 break-words text-foreground">{summary.latestResultLabel || '-'}</p>
              </div>
              <div className="min-w-0 rounded-lg border bg-muted/10 p-2.5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Latest Join</p>
                <p className="mt-1 text-sm font-semibold leading-5 break-words text-foreground">{formatDateLabel(summary.latestJoin)}</p>
              </div>
            </div>

            <div className="space-y-3">
              {filteredHistory.map((entry) => (
                <div key={entry.id} className="rounded-xl border bg-card p-3 shadow-sm">
                  <div className="space-y-3">
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-foreground sm:text-base">{entry.tournament_name}</p>
                          <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${resultBadgeClassMap[entry.result_label] || resultBadgeClassMap.Completed}`}>
                            {entry.result_label}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-muted-foreground">
                          <span className="rounded-full border bg-muted/10 px-2.5 py-1">
                            {getBracketTypeLabel(entry.bracket_type)}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border bg-muted/10 px-2.5 py-1">
                            <CalendarDays className="h-3.5 w-3.5 text-primary" />
                            {formatDateLabel(entry.event_date)}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border bg-muted/10 px-2.5 py-1">
                            <MapPin className="h-3.5 w-3.5 text-primary" />
                            {entry.venue || '-'}
                          </span>
                        </div>
                      </div>

                      {entry.is_champion ? (
                        <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                          <div className="flex items-center gap-1.5">
                            <Trophy className="h-3.5 w-3.5" />
                            Champion Finish
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="rounded-lg border bg-muted/10 px-3">
                      <div className="grid gap-0 divide-y text-sm">
                        <div className="flex items-start justify-between gap-3 py-2.5">
                          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Snapshot IGN</span>
                          <span className="min-w-0 text-right text-sm font-medium leading-5 break-words text-foreground">
                            {entry.participant_ign_snapshot || '-'}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-3 py-2.5">
                          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Joined At</span>
                          <span className="min-w-0 text-right text-sm font-medium leading-5 break-words text-foreground">
                            {formatDateLabel(entry.joined_at)}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-3 py-2.5">
                          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Run Status</span>
                          <span className="min-w-0 text-right text-sm font-medium leading-5 break-words text-foreground">
                            {String(entry.latest_run_status || entry.tournament_status || '-').toUpperCase()}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-3 py-2.5">
                          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Completed At</span>
                          <span className="min-w-0 text-right text-sm font-medium leading-5 break-words text-foreground">
                            {formatDateLabel(entry.latest_run_completed_at)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button asChild variant="outline" size="sm">
                        <Link to={`/plugins/tournament/${entry.tournament_id}`}>
                          <ChevronRight className="mr-2 h-4 w-4" />
                          Open Tournament
                        </Link>
                      </Button>
                      {entry.public_code ? (
                        <Button asChild variant="ghost" size="sm">
                          <a href={`/tournament/${entry.public_code}`} target="_blank" rel="noreferrer">
                            <ExternalLink className="mr-2 h-4 w-4" />
                            Public View
                          </a>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
};

export default TournamentPlayerHistoryPanel;
