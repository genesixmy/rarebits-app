import React from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { getPlayerArchetypeBadgeClass } from '@/plugins/tournament/components/participants/playerArchetypeUi';
import { CalendarClock, Phone, Sparkles, Trophy, User, Zap } from 'lucide-react';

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

const TournamentPlayerOverviewPanel = ({
  profile,
  playerSummary,
}) => {
  const unlockedMilestones = Array.isArray(playerSummary?.unlockedMilestones)
    ? playerSummary.unlockedMilestones.slice(0, 4)
    : [];

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="grid gap-3 sm:gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <Card className="overflow-hidden border-primary/20">
          <CardContent className="p-0">
            <div className="bg-gradient-to-br from-cyan-50 via-white to-emerald-50 p-3.5 sm:p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary sm:h-11 sm:w-11">
                      <User className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-lg font-bold text-foreground sm:text-xl">{profile?.ign || '-'}</p>
                      <p className="truncate text-sm text-muted-foreground">{profile?.full_name || 'Nama belum diisi'}</p>
                      {playerSummary?.archetype?.label ? (
                        <span className={`mt-1.5 inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${getPlayerArchetypeBadgeClass(playerSummary.archetype.tone)}`}>
                          {playerSummary.archetype.label}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                    <span className="inline-flex items-center gap-2">
                      <Phone className="h-4 w-4 text-primary" />
                      {profile?.phone_number || 'Tiada no. tel'}
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <CalendarClock className="h-4 w-4 text-primary" />
                      Last joined {formatDateLabel(playerSummary?.latestJoin)}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-primary/20 bg-white/80 px-3 py-2.5 sm:min-w-[148px]">
                  <p className="text-xs uppercase tracking-[0.18em] text-primary">Momentum</p>
                  <div className="mt-2 flex items-end gap-2.5">
                    <p className="text-xl font-bold text-foreground sm:text-2xl">{playerSummary?.currentChampionStreak ?? 0}</p>
                    <p className="pb-1 text-sm text-muted-foreground">current streak</p>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Best streak: {playerSummary?.bestChampionStreak ?? 0}
                  </p>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border bg-white/80 p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Joined</p>
                  <p className="mt-1 text-lg font-semibold">{playerSummary?.totalJoined ?? 0}</p>
                </div>
                <div className="rounded-xl border bg-white/80 p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Champion</p>
                  <p className="mt-1 text-lg font-semibold">{playerSummary?.championCount ?? 0}</p>
                </div>
                <div className="rounded-xl border bg-white/80 p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Completed</p>
                  <p className="mt-1 text-lg font-semibold">{playerSummary?.completedCount ?? 0}</p>
                </div>
                <div className="rounded-xl border bg-white/80 p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Ongoing</p>
                  <p className="mt-1 text-lg font-semibold">{playerSummary?.ongoingCount ?? 0}</p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-primary/20">
          <CardHeader className="space-y-1 pb-2.5">
            <h2 className="text-base font-semibold">Latest Activity</h2>
            <p className="text-sm text-muted-foreground">
              Snapshot paling relevan untuk rujukan cepat organizer.
            </p>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <div className="rounded-xl border bg-muted/10 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Latest Result</p>
              <p className="mt-1 text-sm font-semibold leading-6 break-words sm:text-base">{playerSummary?.latestResultLabel || '-'}</p>
            </div>
            <div className="rounded-xl border bg-muted/10 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Last Tournament</p>
              <p className="mt-1 text-sm font-semibold leading-6 break-words sm:text-base">{playerSummary?.latestTournamentName || '-'}</p>
            </div>
            <div className="rounded-xl border bg-muted/10 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Registry Created</p>
              <p className="mt-1 text-sm font-semibold leading-6 break-words">{formatDateLabel(profile?.created_at)}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-3 sm:gap-4 xl:grid-cols-[0.95fr_1.05fr]">
        <Card className="border-primary/20">
          <CardHeader className="space-y-1 pb-2.5">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">Milestone Highlights</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Ringkasan unlock paling penting untuk pemain ini setakat ini.
            </p>
          </CardHeader>
          <CardContent>
            {unlockedMilestones.length > 0 ? (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {unlockedMilestones.map((milestone) => (
                  <div key={milestone.key} className="rounded-xl border border-emerald-300 bg-emerald-50 p-3">
                    <p className="text-sm font-semibold text-emerald-800">{milestone.label}</p>
                    <p className="mt-1 text-xs text-emerald-700">{milestone.description}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border bg-muted/10 p-4 text-sm text-muted-foreground">
                Belum ada milestone unlocked lagi.
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-primary/20">
          <CardHeader className="space-y-1 pb-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">Profile Signals</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Petunjuk ringkas untuk bantu anda baca profil pemain dengan cepat.
            </p>
          </CardHeader>
          <CardContent className="grid gap-2.5 sm:grid-cols-2">
            <div className="rounded-xl border bg-muted/10 p-3 sm:col-span-2">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Player Archetype</p>
              <p className="mt-1 text-base font-semibold">
                {playerSummary?.archetype?.label || 'New Challenger'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {playerSummary?.archetype?.description || 'Still building early tournament history and key milestones.'}
              </p>
            </div>
            <div className="rounded-xl border bg-muted/10 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Consistency</p>
              <p className="mt-1 text-base font-semibold">
                {playerSummary?.completedCount > 0 ? 'Active Competitor' : 'Getting Started'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {playerSummary?.completedCount ?? 0} completed tournament direkodkan.
              </p>
            </div>
            <div className="rounded-xl border bg-muted/10 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Crown Status</p>
              <p className="mt-1 text-base font-semibold">
                {(playerSummary?.championCount ?? 0) > 0 ? 'Crowned Player' : 'Chasing First Crown'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {(playerSummary?.championCount ?? 0)} champion finish direkodkan.
              </p>
            </div>
            <div className="rounded-xl border bg-muted/10 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Attendance</p>
              <p className="mt-1 text-base font-semibold">
                {(playerSummary?.totalJoined ?? 0) >= 5 ? 'Regular' : 'Developing'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {(playerSummary?.totalJoined ?? 0)} tournament dalam registry semasa.
              </p>
            </div>
            <div className="rounded-xl border bg-muted/10 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Current Form</p>
              <p className="mt-1 text-base font-semibold">{playerSummary?.latestResultLabel || 'No Result Yet'}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Tournament terkini: {playerSummary?.latestTournamentName || '-'}.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default TournamentPlayerOverviewPanel;
