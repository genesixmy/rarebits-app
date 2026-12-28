import React from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { getPlayerArchetypeBadgeClass } from '@/plugins/tournament/components/participants/playerArchetypeUi';
import { Loader2, Search, Sparkles, Star, Trophy, Users } from 'lucide-react';

const resultBadgeMap = {
  Champion: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  Ongoing: 'border-amber-300 bg-amber-50 text-amber-700',
  Completed: 'border-slate-300 bg-slate-100 text-slate-700',
  Draft: 'border-slate-300 bg-slate-100 text-slate-700',
  Cancelled: 'border-rose-300 bg-rose-50 text-rose-700',
};

const TournamentPlayerRegistryListPanel = ({
  profiles = [],
  searchTerm = '',
  isLoading = false,
  isError = false,
  error = null,
  onOpen,
}) => {
  return (
    <Card className="border-primary/20">
      <CardHeader className="space-y-3">
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Registry Players</h2>
          <p className="text-sm text-muted-foreground">
            Senarai ringkas pemain. Tap kad untuk buka halaman individu.
          </p>
        </div>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            Memuatkan registry pemain...
          </div>
        ) : isError ? (
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-6 text-sm text-rose-700">
            Gagal memuatkan registry pemain. {error?.message || 'Sila cuba semula.'}
          </div>
        ) : profiles.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-muted/10 px-4 py-10 text-center text-sm text-muted-foreground">
            <Search className="mx-auto mb-3 h-5 w-5 text-primary" />
            Tiada rekod pemain ditemui. Tambah registry pemain untuk mula simpan sejarah penyertaan.
          </div>
        ) : (
          <div className="space-y-3">
            {profiles.map((profile) => {
              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => onOpen?.(profile.id)}
                  className="w-full rounded-2xl border border-border bg-card p-4 text-left transition-all hover:border-primary/40 hover:bg-muted/10"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-lg font-semibold text-foreground">{profile.ign}</span>
                        {profile.player_title ? (
                          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getPlayerArchetypeBadgeClass(profile.player_title_tone)}`}>
                            {profile.player_title}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 space-y-0.5">
                        <p className="truncate text-sm text-muted-foreground">{profile.full_name || 'Nama belum diisi'}</p>
                        <p className="truncate text-xs text-muted-foreground">{profile.phone_number || 'Tiada no. tel'}</p>
                      </div>
                    </div>

                    <div className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
                      Lv. {profile.level || 1}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-full border bg-muted/10 px-2.5 py-1">
                      <Trophy className="h-3.5 w-3.5 text-primary" />
                      {profile.champion_count || 0} crown
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border bg-muted/10 px-2.5 py-1">
                      <Users className="h-3.5 w-3.5 text-primary" />
                      {profile.match_win_count || 0}-{profile.match_loss_count || 0}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border bg-muted/10 px-2.5 py-1">
                      <Star className="h-3.5 w-3.5 text-primary" />
                      {profile.xp || 0} XP
                    </span>
                    {profile.latest_result_label ? (
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold ${resultBadgeMap[profile.latest_result_label] || resultBadgeMap.Completed}`}>
                        <Sparkles className="h-3.5 w-3.5" />
                        {profile.latest_result_label}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default TournamentPlayerRegistryListPanel;
