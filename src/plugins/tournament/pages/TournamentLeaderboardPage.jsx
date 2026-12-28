import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/SupabaseAuthContext.jsx';
import TournamentPlayerDateFilterBar from '@/plugins/tournament/components/participants/TournamentPlayerDateFilterBar';
import { getPlayerArchetypeBadgeClass } from '@/plugins/tournament/components/participants/playerArchetypeUi';
import { useTournamentPlayerLeaderboard } from '@/plugins/tournament/hooks/useTournamentPlugin';
import { ChevronRight, Crown, ExternalLink, Medal, Search, Sparkles, Trophy } from 'lucide-react';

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

const rankAccentClassMap = {
  1: 'border-amber-300 bg-gradient-to-br from-amber-50 via-white to-yellow-50',
  2: 'border-slate-300 bg-gradient-to-br from-slate-50 via-white to-slate-100',
  3: 'border-orange-300 bg-gradient-to-br from-orange-50 via-white to-amber-50',
};

const leaderboardFilterDefinitions = [
  {
    key: 'championsOnly',
    label: 'Champions only',
  },
  {
    key: 'highLevelOnly',
    label: 'Level 5+',
  },
  {
    key: 'recentlyActiveOnly',
    label: 'Active 30d',
  },
];

const TournamentLeaderboardPage = () => {
  const { user } = useAuth();
  const userId = user?.id;
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('all');
  const [filters, setFilters] = useState({
    championsOnly: false,
    highLevelOnly: false,
    recentlyActiveOnly: false,
  });

  const {
    data: leaderboard = [],
    isLoading,
    isError,
    error,
  } = useTournamentPlayerLeaderboard({
    userId,
    searchTerm,
    filters: {
      ...filters,
      dateFilter,
    },
  });

  const summary = useMemo(() => {
    const rankedPlayers = Array.isArray(leaderboard) ? leaderboard : [];
    return {
      totalPlayers: rankedPlayers.length,
      highestLevel: rankedPlayers.reduce((highest, player) => Math.max(highest, Number(player?.level || 1)), 1),
      totalCrowns: rankedPlayers.reduce((sum, player) => sum + Number(player?.champion_count || 0), 0),
      totalMatchWins: rankedPlayers.reduce((sum, player) => sum + Number(player?.match_win_count || 0), 0),
    };
  }, [leaderboard]);

  const podiumPlayers = leaderboard.slice(0, 3);
  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  const toggleFilter = (filterKey) => {
    setFilters((current) => ({
      ...current,
      [filterKey]: !current[filterKey],
    }));
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="page-title">Tournament Leaderboard</h1>
          <p className="text-sm text-muted-foreground">
            Ranking plugin-only berdasarkan level, XP, champion count, dan match wins semasa.
          </p>
        </div>
        <Button asChild variant="outline" className="w-full md:w-auto">
          <Link to="/plugins/tournament/players">
            <ExternalLink className="mr-2 h-4 w-4" />
            Buka Registry Players
          </Link>
        </Button>
      </div>

      <Card className="border-primary/20">
        <CardContent className="p-3.5 sm:p-4">
          <div className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-500" />
              <Input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className="pl-10"
                placeholder="Cari leaderboard ikut IGN, nama, atau no. tel..."
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 rounded-full border bg-primary/5 px-2.5 py-1">
                <Trophy className="h-3.5 w-3.5 text-primary" />
                {summary.totalPlayers} ranked
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border bg-muted/10 px-2.5 py-1">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                Highest Lv. {summary.highestLevel}
              </span>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {leaderboardFilterDefinitions.map((filterDefinition) => {
              const isActive = Boolean(filters[filterDefinition.key]);
              return (
                <button
                  key={filterDefinition.key}
                  type="button"
                  onClick={() => toggleFilter(filterDefinition.key)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    isActive
                      ? 'border-primary/30 bg-primary/10 text-primary'
                      : 'border-border bg-white text-muted-foreground hover:border-primary/20 hover:text-foreground'
                  }`}
                >
                  {filterDefinition.label}
                </button>
              );
            })}

            {activeFilterCount > 0 ? (
              <button
                type="button"
                onClick={() => setFilters({
                  championsOnly: false,
                  highLevelOnly: false,
                  recentlyActiveOnly: false,
                })}
                className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:border-rose-300"
              >
                Reset filters
              </button>
            ) : null}
          </div>

          <div className="mt-3">
            <TournamentPlayerDateFilterBar
              value={dateFilter}
              onChange={setDateFilter}
              label="Leaderboard Range"
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Card className="border-primary/20">
          <CardContent className="p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Ranked Players</p>
            <p className="mt-1 text-lg font-semibold sm:text-2xl">{summary.totalPlayers}</p>
          </CardContent>
        </Card>
        <Card className="border-primary/20">
          <CardContent className="p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Highest Level</p>
            <p className="mt-1 text-lg font-semibold sm:text-2xl">Lv. {summary.highestLevel}</p>
          </CardContent>
        </Card>
        <Card className="border-primary/20">
          <CardContent className="p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Total Crowns</p>
            <p className="mt-1 text-lg font-semibold sm:text-2xl">{summary.totalCrowns}</p>
          </CardContent>
        </Card>
        <Card className="border-primary/20">
          <CardContent className="p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Match Wins Logged</p>
            <p className="mt-1 text-lg font-semibold sm:text-2xl">{summary.totalMatchWins}</p>
          </CardContent>
        </Card>
      </div>

      {podiumPlayers.length > 0 ? (
        <div className="grid gap-3 lg:grid-cols-3">
          {podiumPlayers.map((player, index) => {
            const rank = index + 1;
            return (
              <Card key={player.id} className={rankAccentClassMap[rank] || 'border-primary/20'}>
                <CardHeader className="flex flex-row items-start justify-between gap-3 p-4 pb-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                      Rank #{rank}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-bold text-foreground">{player.ign}</h2>
                      {player.player_title ? (
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getPlayerArchetypeBadgeClass(player.player_title_tone)}`}>
                          {player.player_title}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{player.full_name || 'Nama belum diisi'}</p>
                  </div>
                  <div className="rounded-full border border-primary/20 bg-white/80 px-3 py-1 text-xs font-semibold text-primary">
                    Lv. {player.level || 1}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 p-4 pt-0">
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <span className="rounded-full border bg-white/80 px-2.5 py-1 text-muted-foreground">
                      XP {player.xp || 0}
                    </span>
                    <span className="rounded-full border bg-white/80 px-2.5 py-1 text-muted-foreground">
                      {player.champion_count || 0} crowns
                    </span>
                    <span className="rounded-full border bg-white/80 px-2.5 py-1 text-muted-foreground">
                      W-L {player.match_win_count || 0}-{player.match_loss_count || 0}
                    </span>
                    {player.latest_result_label ? (
                      <span className="rounded-full border bg-white/80 px-2.5 py-1 text-muted-foreground">
                        {player.latest_result_label}
                      </span>
                    ) : null}
                  </div>
                  <Button asChild variant="outline" className="w-full">
                    <Link to={`/plugins/tournament/players/${player.id}`}>
                      <ExternalLink className="mr-2 h-4 w-4" />
                      Open Player
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}

      <Card className="border-primary/20">
        <CardHeader className="flex flex-row items-center gap-2 p-4 pb-3">
          <Medal className="h-5 w-5 text-primary" />
          <div>
            <h2 className="text-lg font-semibold">Full Ranking</h2>
            <p className="text-sm text-muted-foreground">
              Sorting: level, XP, crowns, match wins, joined tournaments.
            </p>
          </div>
        </CardHeader>

        <CardContent className="p-4 pt-0">
          {isLoading ? (
            <div className="rounded-xl border border-dashed bg-muted/10 px-4 py-10 text-center text-sm text-muted-foreground">
              Memuatkan leaderboard...
            </div>
          ) : isError ? (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-6 text-sm text-rose-700">
              Gagal memuatkan leaderboard. {error?.message || 'Sila cuba semula.'}
            </div>
          ) : leaderboard.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-muted/10 px-4 py-10 text-center text-sm text-muted-foreground">
              Tiada pemain untuk dipaparkan dalam leaderboard buat masa ini.
            </div>
          ) : (
            <div className="space-y-3">
              {leaderboard.map((player, index) => (
                <Link
                  key={player.id}
                  to={`/plugins/tournament/players/${player.id}`}
                  className="grid gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/30 hover:bg-muted/10 lg:grid-cols-[auto_1fr_auto]"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border bg-primary/10 text-sm font-bold text-primary sm:h-12 sm:w-12 sm:text-lg">
                      #{index + 1}
                    </div>
                    <div className="hidden sm:block">
                      <div className="inline-flex items-center gap-1 rounded-full border bg-muted/10 px-2.5 py-1 text-xs text-muted-foreground">
                        <Crown className="h-3.5 w-3.5 text-primary" />
                        {player.champion_count || 0} crowns
                      </div>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-base font-semibold text-foreground sm:text-lg">{player.ign}</span>
                      {player.player_title ? (
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getPlayerArchetypeBadgeClass(player.player_title_tone)}`}>
                          {player.player_title}
                        </span>
                      ) : null}
                      <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
                        Lv. {player.level || 1}
                      </span>
                      {player.latest_result_label ? (
                        <span className="rounded-full border bg-white px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                          {player.latest_result_label}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                      <span>{player.full_name || 'Nama belum diisi'}</span>
                      <span>{player.phone_number || 'Tiada no. tel'}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                      <span className="rounded-full border bg-white/80 px-2.5 py-1 text-muted-foreground">
                        XP {player.xp || 0}
                      </span>
                      <span className="rounded-full border bg-white/80 px-2.5 py-1 text-muted-foreground">
                        Joined {player.joined_tournaments || 0}x
                      </span>
                      <span className="rounded-full border bg-white/80 px-2.5 py-1 text-muted-foreground">
                        W-L {player.match_win_count || 0}-{player.match_loss_count || 0}
                      </span>
                      <span className="rounded-full border bg-white/80 px-2.5 py-1 text-muted-foreground">
                        Last {formatDateLabel(player.last_joined_at)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start justify-end">
                    <span className="inline-flex items-center gap-1 rounded-full border bg-white px-2.5 py-1 text-xs text-muted-foreground">
                      Open
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default TournamentLeaderboardPage;
