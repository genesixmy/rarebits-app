import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { PLAYER_MILESTONE_DEFINITIONS } from '@/plugins/tournament/config/playerProfileSummary';
import { ChevronDown, ExternalLink, Flame, Loader2, Lock, Sparkles, Trophy } from 'lucide-react';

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

const milestoneCategoryLabelMap = {
  attendance: 'Attendance',
  crown: 'Crown',
  match: 'Match',
  streak: 'Streak',
  general: 'General',
};

const TournamentPlayerGamifyPanel = ({
  gamifyState,
  gamifyProgression,
  playerSummary,
  isLoading = false,
  isError = false,
  error = null,
  onRefresh,
  isRefreshing = false,
}) => {
  const unlockedBadges = Array.isArray(gamifyState?.badges) ? gamifyState.badges : [];

  const milestoneDescriptionMap = useMemo(() => (
    new Map(PLAYER_MILESTONE_DEFINITIONS.map((definition) => [definition.key, definition.description]))
  ), []);

  const lockedMilestones = useMemo(() => (
    (Array.isArray(playerSummary?.milestones) ? playerSummary.milestones : [])
      .filter((milestone) => !milestone.unlocked)
      .slice(0, 3)
  ), [playerSummary?.milestones]);

  const sortedBadges = useMemo(() => (
    [...unlockedBadges].sort(
      (left, right) => new Date(right?.unlocked_at || 0).getTime() - new Date(left?.unlocked_at || 0).getTime()
    )
  ), [unlockedBadges]);

  const joinedTournamentCount = gamifyState?.stats?.joined_tournaments_count ?? playerSummary?.totalJoined ?? 0;
  const completedTournamentCount = gamifyState?.stats?.completed_tournaments_count ?? playerSummary?.completedCount ?? 0;
  const championCount = gamifyState?.stats?.champion_count ?? playerSummary?.championCount ?? 0;
  const matchWinCount = gamifyState?.stats?.match_win_count ?? playerSummary?.matchWinCount ?? 0;
  const matchLossCount = gamifyState?.stats?.match_loss_count ?? playerSummary?.matchLossCount ?? 0;
  const currentChampionStreak = gamifyState?.stats?.current_champion_streak ?? playerSummary?.currentChampionStreak ?? 0;
  const bestChampionStreak = gamifyState?.stats?.best_champion_streak ?? playerSummary?.bestChampionStreak ?? 0;
  const matchWinRate = playerSummary?.matchWinRate;

  return (
    <Card className="border-primary/20">
      <CardHeader className="space-y-3 p-4 sm:flex sm:flex-row sm:items-start sm:justify-between sm:space-y-0 sm:p-6">
        <div>
          <h2 className="text-base font-semibold">Gamify Snapshot</h2>
          <p className="text-sm text-muted-foreground">
            Persistent stats, level progression, dan badge unlock untuk pemain ini.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={isRefreshing}
        >
          <Sparkles className="mr-2 h-4 w-4" />
          {isRefreshing ? 'Syncing...' : 'Refresh Gamify'}
        </Button>
      </CardHeader>

      <CardContent className="space-y-3 p-4 pt-0 sm:space-y-4 sm:p-6 sm:pt-0">
        {isLoading ? (
          <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuatkan gamify snapshot...
          </div>
        ) : isError ? (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            Gagal memuatkan gamify snapshot. {error?.message || 'Sila cuba semula.'}
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:gap-4 xl:grid-cols-[1.15fr_0.85fr]">
              <div className="rounded-2xl border border-primary/20 bg-gradient-to-br from-cyan-50 via-white to-emerald-50 p-3.5 sm:p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Level Progress</p>
                    <div className="mt-3 flex items-end gap-3">
                      <p className="text-2xl font-bold text-foreground sm:text-3xl">Lv. {gamifyProgression?.level ?? '-'}</p>
                      <p className="pb-1 text-sm text-muted-foreground">{gamifyProgression?.xp ?? 0} XP</p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-primary/20 bg-white/80 px-3 py-2.5 text-sm sm:min-w-[168px]">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">To Next Level</p>
                    <p className="mt-1 font-semibold text-foreground">
                      {gamifyProgression
                        ? `${gamifyProgression.xpIntoLevel} / ${gamifyProgression.xpForNextLevel} XP`
                        : '-'}
                    </p>
                  </div>
                </div>

                <div className="mt-4 h-3 overflow-hidden rounded-full bg-primary/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 transition-[width] duration-300"
                    style={{ width: `${gamifyProgression?.progressPercent ?? 0}%` }}
                  />
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 xl:grid-cols-3">
                  <div className="rounded-xl border bg-white/80 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Joined</p>
                    <p className="mt-1 text-lg font-semibold">{joinedTournamentCount}</p>
                  </div>
                  <div className="rounded-xl border bg-white/80 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Completed</p>
                    <p className="mt-1 text-lg font-semibold">{completedTournamentCount}</p>
                  </div>
                  <div className="rounded-xl border bg-white/80 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Champion</p>
                    <p className="mt-1 text-lg font-semibold">{championCount}</p>
                  </div>
                  <div className="rounded-xl border bg-white/80 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Match Wins</p>
                    <p className="mt-1 text-lg font-semibold">{matchWinCount}</p>
                  </div>
                  <div className="rounded-xl border bg-white/80 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Match Losses</p>
                    <p className="mt-1 text-lg font-semibold">{matchLossCount}</p>
                  </div>
                  <div className="rounded-xl border bg-white/80 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Best Streak</p>
                    <p className="mt-1 text-lg font-semibold">{bestChampionStreak}</p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-primary/20 bg-muted/10 p-3.5 sm:p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Flame className="h-4 w-4 text-primary" />
                  Current Momentum
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5 xl:grid-cols-1">
                  <div className="rounded-xl border bg-white/80 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Current Streak</p>
                    <p className="mt-1 text-lg font-semibold">{currentChampionStreak}</p>
                  </div>
                  <div className="rounded-xl border bg-white/80 p-3 col-span-2 xl:col-span-1">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Latest Result</p>
                    <p className="mt-1 text-sm font-semibold break-words sm:text-base">{playerSummary?.latestResultLabel || '-'}</p>
                    <p className="mt-1 text-sm text-muted-foreground break-words">{playerSummary?.latestTournamentName || 'Belum ada tournament terkini.'}</p>
                  </div>
                  <div className="rounded-xl border bg-white/80 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Unlocked Badges</p>
                    <p className="mt-1 text-lg font-semibold">{sortedBadges.length}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Last synced: {formatDateLabel(gamifyState?.stats?.last_synced_at)}
                    </p>
                  </div>
                  <div className="rounded-xl border bg-white/80 p-3">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">Win Rate</p>
                    <p className="mt-1 text-lg font-semibold">{matchWinRate ?? '-'}{matchWinRate !== null ? '%' : ''}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {matchWinCount} menang / {matchLossCount} kalah
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:gap-4 xl:grid-cols-[1.2fr_0.8fr]">
              <div className="rounded-xl border bg-primary/5 p-4">
                <div className="flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-primary" />
                  <p className="text-sm font-semibold text-foreground">Unlocked Badges</p>
                </div>

                {sortedBadges.length > 0 ? (
                  <div className="mt-3 grid items-start gap-2.5 sm:grid-cols-2">
                    {sortedBadges.map((badge) => (
                      <details key={badge.id || `${badge.profile_id}-${badge.badge_key}`} className="group self-start rounded-xl border border-emerald-300 bg-white p-3">
                        <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-foreground">{badge.badge_label}</p>
                              <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                Unlocked
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {formatDateLabel(badge.unlocked_at)}
                            </p>
                            {badge.source_tournament_name ? (
                              <p className="mt-1 text-xs text-muted-foreground">
                                Triggered by {badge.source_tournament_name}
                              </p>
                            ) : null}
                          </div>
                          <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                        </summary>

                        <div className="mt-3 space-y-3 border-t pt-3">
                          <div>
                            <p className="text-xs uppercase tracking-wide text-muted-foreground">Milestone</p>
                            <p className="mt-1 text-sm text-foreground">
                              {badge?.metadata_json?.description || milestoneDescriptionMap.get(badge.badge_key) || 'Unlocked milestone badge.'}
                            </p>
                          </div>

                          <div className="space-y-2 rounded-lg border bg-muted/10 p-3">
                            <div className="flex items-start justify-between gap-3 text-sm">
                              <span className="text-muted-foreground">Source Tournament</span>
                              <span className="min-w-0 text-right font-medium text-foreground">
                                {badge.source_tournament_name || 'Backfill / sync lama'}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-3 text-sm">
                              <span className="text-muted-foreground">Run Status</span>
                              <span className="min-w-0 text-right font-medium text-foreground">
                                {String(badge.source_run_status || badge.source_tournament_status || '-').toUpperCase()}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-3 text-sm">
                              <span className="text-muted-foreground">Run Champion</span>
                              <span className="min-w-0 text-right font-medium text-foreground">
                                {badge.source_run_champion_name || '-'}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-3 text-sm">
                              <span className="text-muted-foreground">Completed At</span>
                              <span className="min-w-0 text-right font-medium text-foreground">
                                {formatDateLabel(badge.source_run_completed_at)}
                              </span>
                            </div>
                          </div>

                          {badge?.metadata_json?.summary_snapshot ? (
                            <div className="rounded-lg border bg-primary/5 p-3">
                              <p className="text-xs uppercase tracking-wide text-muted-foreground">Unlock Snapshot</p>
                              <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                                <span className="rounded-full border bg-white px-2.5 py-1 text-muted-foreground">
                                  Joined {badge.metadata_json.summary_snapshot.total_joined ?? 0}
                                </span>
                                <span className="rounded-full border bg-white px-2.5 py-1 text-muted-foreground">
                                  Crowns {badge.metadata_json.summary_snapshot.champion_count ?? 0}
                                </span>
                                <span className="rounded-full border bg-white px-2.5 py-1 text-muted-foreground">
                                  Match Wins {badge.metadata_json.summary_snapshot.match_win_count ?? 0}
                                </span>
                                <span className="rounded-full border bg-white px-2.5 py-1 text-muted-foreground">
                                  Best Streak {badge.metadata_json.summary_snapshot.best_champion_streak ?? 0}
                                </span>
                              </div>
                            </div>
                          ) : null}

                          <div className="flex flex-wrap gap-2">
                            {badge.source_tournament_id ? (
                              <Button asChild variant="outline" size="sm">
                                <Link to={`/plugins/tournament/${badge.source_tournament_id}`}>
                                  Open Tournament
                                </Link>
                              </Button>
                            ) : null}
                            {badge.source_tournament_public_code ? (
                              <Button asChild variant="ghost" size="sm">
                                <a href={`/tournament/${badge.source_tournament_public_code}`} target="_blank" rel="noreferrer">
                                  <ExternalLink className="mr-2 h-4 w-4" />
                                  Public View
                                </a>
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </details>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    Belum ada badge unlocked. Stat akan terus sync bila tournament difinalize atau participant history dikemaskini.
                  </p>
                )}
              </div>

              <div className="rounded-xl border bg-muted/10 p-4">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-primary" />
                  <p className="text-sm font-semibold text-foreground">Next Milestones</p>
                </div>
                {lockedMilestones.length > 0 ? (
                  <div className="mt-3 space-y-2.5">
                    {lockedMilestones.map((milestone) => (
                      <div key={milestone.key} className="rounded-xl border bg-white/80 p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-foreground">{milestone.label}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{milestone.description}</p>
                          </div>
                          <span className="rounded-full border bg-muted/10 px-2 py-0.5 text-[11px] text-muted-foreground">
                            {milestoneCategoryLabelMap[milestone.category] || milestoneCategoryLabelMap.general}
                          </span>
                        </div>
                        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted/20">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 transition-[width] duration-300"
                            style={{ width: `${milestone.progressPercent ?? 0}%` }}
                          />
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                          <span>
                            {milestone.currentValue ?? 0} / {milestone.targetValue ?? 0}
                          </span>
                          <span>
                            Lagi {milestone.remainingCount ?? 0}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    Semua milestone semasa sudah dibuka. Boleh tambah milestone baru pada step gamify seterusnya.
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
};

export default TournamentPlayerGamifyPanel;
