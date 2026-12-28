import React, { useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import TournamentPlayerHistoryPanel from '@/plugins/tournament/components/participants/TournamentPlayerHistoryPanel';
import { buildTournamentPlayerSummary } from '@/plugins/tournament/config/playerProfileSummary';
import { Flame, Trophy, Users } from 'lucide-react';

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

const TournamentPlayerProfileSections = ({
  profile,
  history = [],
  isLoadingHistory = false,
  isHistoryError = false,
  historyError = null,
  dateFilter = 'all',
  onDateFilterChange,
  summaryDescription = 'Paparan ringkas untuk pemain terpilih. Rekod lama kekal ikut snapshot tournament asal.',
  hideSummaryCard = false,
  hideHistoryCard = false,
  stacked = false,
}) => {
  const summary = useMemo(() => {
    return buildTournamentPlayerSummary({
      history,
      profile,
    });
  }, [history, profile]);

  const summaryCard = (
    <Card className="border-primary/20">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Player Summary</CardTitle>
        <CardDescription>{summaryDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        {profile ? (
          <div className="space-y-4">
            <div className="rounded-xl border bg-muted/10 p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Users className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-lg font-semibold">{profile.ign}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {profile.full_name || 'Nama belum diisi'}
                  </p>
                </div>
              </div>
              <div className="mt-3 space-y-1 text-sm text-muted-foreground">
                <p>No. Tel: {profile.phone_number || '-'}</p>
                <p>Last joined: {formatDateLabel(profile.last_joined_at)}</p>
                <p>Created: {formatDateLabel(profile.created_at)}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border bg-muted/10 p-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Joined Tournaments</p>
                <p className="mt-1 text-xl font-semibold">{summary.totalJoined}</p>
              </div>
              <div className="rounded-lg border bg-muted/10 p-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Champion Count</p>
                <p className="mt-1 text-xl font-semibold">{summary.championCount}</p>
              </div>
              <div className="rounded-lg border bg-muted/10 p-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Latest Result</p>
                <p className="mt-1 text-xl font-semibold">{summary.latestResultLabel || '-'}</p>
              </div>
              <div className="rounded-lg border bg-primary/5 p-3">
                <p className="flex items-center gap-2 text-xs uppercase tracking-wide text-primary">
                  <Flame className="h-3.5 w-3.5" />
                  Current Streak
                </p>
                <p className="mt-1 text-xl font-semibold">{summary.currentChampionStreak}</p>
                <p className="text-sm text-muted-foreground">Best streak: {summary.bestChampionStreak}</p>
              </div>
            </div>

            <div className="rounded-lg border bg-primary/5 p-3">
              <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-primary">
                <Trophy className="h-3.5 w-3.5" />
                Milestones
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {summary.milestones.map((milestone) => (
                  <span
                    key={milestone.key}
                    className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                      milestone.unlocked
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        : 'border-slate-300 bg-slate-100 text-slate-500'
                    }`}
                    title={milestone.description}
                  >
                    {milestone.label}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Foundation ini masih derived dari history. Badge persistence dan progression layer akan datang kemudian.
              </p>
            </div>
          </div>
        ) : (
          <div className="py-10 text-sm text-muted-foreground">
            Pilih satu rekod pemain untuk lihat detail dan sejarah penyertaan.
          </div>
        )}
      </CardContent>
    </Card>
  );

  const historyCard = (
    <TournamentPlayerHistoryPanel
      profile={profile}
      history={history}
      isLoading={isLoadingHistory}
      isError={isHistoryError}
      error={historyError}
      dateFilter={dateFilter}
      onDateFilterChange={onDateFilterChange}
    />
  );

  if (hideSummaryCard && hideHistoryCard) {
    return null;
  }

  if (hideSummaryCard) {
    return historyCard;
  }

  if (hideHistoryCard) {
    return summaryCard;
  }

  if (stacked) {
    return (
      <div className="space-y-4">
        {summaryCard}
        {historyCard}
      </div>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
      {summaryCard}
      {historyCard}
    </div>
  );
};

export default TournamentPlayerProfileSections;
