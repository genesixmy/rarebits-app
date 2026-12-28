import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import TournamentPlayerDateFilterBar from '@/plugins/tournament/components/participants/TournamentPlayerDateFilterBar';
import { buildTournamentPlayerActivityTimeline } from '@/plugins/tournament/config/playerActivityTimeline';
import { CalendarClock, ChevronRight, ExternalLink, Loader2, Sparkles, Trophy, UserPlus } from 'lucide-react';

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

const eventToneClassMap = {
  attendance: 'border-cyan-300 bg-cyan-50 text-cyan-700',
  crown: 'border-amber-300 bg-amber-50 text-amber-700',
  badge: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  general: 'border-slate-300 bg-slate-100 text-slate-700',
};

const eventIconMap = {
  joined: UserPlus,
  result: Trophy,
  badge: Sparkles,
};

const eventTypeLabelMap = {
  joined: 'Join',
  result: 'Result',
  badge: 'Badge',
};

const TournamentPlayerTimelinePanel = ({
  profile,
  history = [],
  badges = [],
  isLoadingHistory = false,
  isLoadingGamify = false,
  isHistoryError = false,
  historyError = null,
  isGamifyError = false,
  gamifyError = null,
  dateFilter = 'all',
  onDateFilterChange,
}) => {
  const timeline = useMemo(() => buildTournamentPlayerActivityTimeline({
    history,
    badges,
    dateFilter,
  }), [badges, dateFilter, history]);

  return (
    <Card className="border-primary/20">
      <CardHeader className="space-y-1 pb-2.5">
        <CardTitle className="text-base">Activity Timeline</CardTitle>
        <CardDescription>
          Gabungan aktiviti join tournament, result bracket, dan unlock badge untuk pemain ini.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        <TournamentPlayerDateFilterBar
          value={dateFilter}
          onChange={onDateFilterChange}
          label="Timeline Range"
        />

        {!profile ? (
          <div className="py-10 text-sm text-muted-foreground">
            Pilih rekod pemain untuk melihat timeline.
          </div>
        ) : isLoadingHistory || isLoadingGamify ? (
          <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuatkan activity timeline...
          </div>
        ) : isHistoryError || isGamifyError ? (
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-6 text-sm text-rose-700">
            Gagal memuatkan activity timeline. {historyError?.message || gamifyError?.message || 'Sila cuba semula.'}
          </div>
        ) : timeline.events.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-muted/10 px-4 py-10 text-center text-sm text-muted-foreground">
            Belum ada aktiviti direkodkan untuk pemain ini.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <div className="rounded-lg border bg-muted/10 p-2.5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Total Events</p>
                <p className="mt-1 text-lg font-semibold">{timeline.summary.totalEvents}</p>
              </div>
              <div className="rounded-lg border bg-muted/10 p-2.5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Joins</p>
                <p className="mt-1 text-lg font-semibold">{timeline.summary.joinEvents}</p>
              </div>
              <div className="rounded-lg border bg-muted/10 p-2.5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Results</p>
                <p className="mt-1 text-lg font-semibold">{timeline.summary.resultEvents}</p>
              </div>
              <div className="rounded-lg border bg-muted/10 p-2.5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Badges</p>
                <p className="mt-1 text-lg font-semibold">{timeline.summary.badgeEvents}</p>
              </div>
            </div>

            <div className="space-y-3">
              {timeline.events.map((event) => {
                const EventIcon = eventIconMap[event.type] || CalendarClock;
                return (
                  <div key={event.id} className="rounded-xl border bg-card p-3 shadow-sm">
                    <div className="flex items-start gap-3">
                      <div className={`mt-0.5 rounded-xl border px-2.5 py-2 ${eventToneClassMap[event.tone] || eventToneClassMap.general}`}>
                        <EventIcon className="h-4 w-4" />
                      </div>

                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-semibold text-foreground sm:text-base">{event.title}</p>
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${eventToneClassMap[event.tone] || eventToneClassMap.general}`}>
                                {eventTypeLabelMap[event.type] || 'Event'}
                              </span>
                            </div>
                            <p className="mt-1 text-sm text-foreground break-words">{event.description}</p>
                            <p className="mt-1 text-xs text-muted-foreground break-words">{event.detail}</p>
                          </div>
                          <p className="shrink-0 text-xs text-muted-foreground">
                            {formatDateLabel(event.timestamp)}
                          </p>
                        </div>

                        {Array.isArray(event.chips) && event.chips.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 text-xs">
                            {event.chips.map((chip) => (
                              <span key={`${event.id}-${chip}`} className="rounded-full border bg-muted/10 px-2.5 py-1 text-muted-foreground">
                                {chip}
                              </span>
                            ))}
                          </div>
                        ) : null}

                        {(event.tournamentId || event.publicCode) ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {event.tournamentId ? (
                              <Button asChild variant="outline" size="sm">
                                <Link to={`/plugins/tournament/${event.tournamentId}`}>
                                  <ChevronRight className="mr-2 h-4 w-4" />
                                  Open Tournament
                                </Link>
                              </Button>
                            ) : null}
                            {event.publicCode ? (
                              <Button asChild variant="ghost" size="sm">
                                <a href={`/tournament/${event.publicCode}`} target="_blank" rel="noreferrer">
                                  <ExternalLink className="mr-2 h-4 w-4" />
                                  Public View
                                </a>
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
};

export default TournamentPlayerTimelinePanel;
