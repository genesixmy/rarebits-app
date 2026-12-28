import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useTournamentPlayerRegistry } from '@/plugins/tournament/hooks/useTournamentPlugin';
import {
  TOURNAMENT_TEAM_ROSTER_SIZE,
  normalizeTournamentTeamSeedNumber,
} from '@/plugins/tournament/config/tournamentTeams.js';
import {
  ArrowDown,
  ArrowUp,
  Loader2,
  Phone,
  Plus,
  Search,
  Shield,
  Users,
  X,
} from 'lucide-react';

const toProfileSnapshot = (profile) => ({
  id: profile?.id || null,
  ign: profile?.ign || 'Unknown',
  full_name: profile?.full_name || '',
  phone_number: profile?.phone_number || '',
});

const getInitialValues = (team = null) => ({
  team_name: team?.team_name || '',
  seed_number: team?.seed_number ? String(team.seed_number) : '',
  roster: (Array.isArray(team?.roster) ? team.roster : [])
    .map((member) => member?.profile)
    .filter((profile) => profile?.id)
    .map(toProfileSnapshot),
});

const TournamentTeamFormModal = ({
  userId,
  team = null,
  teams = [],
  maxTeams = 0,
  onCancel,
  onSubmit,
  isSubmitting = false,
}) => {
  const [values, setValues] = useState(() => getInitialValues(team));
  const [searchTerm, setSearchTerm] = useState('');
  const [formError, setFormError] = useState('');

  const {
    data: registryPlayers = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useTournamentPlayerRegistry({
    userId,
    searchTerm,
    enabled: Boolean(userId),
  });

  useEffect(() => {
    setValues(getInitialValues(team));
    setSearchTerm('');
    setFormError('');
  }, [team]);

  const mode = team?.id ? 'edit' : 'create';

  const assignedProfileMap = useMemo(() => {
    const mapping = new Map();
    (Array.isArray(teams) ? teams : []).forEach((existingTeam) => {
      if (!existingTeam?.id || existingTeam.id === team?.id) return;
      (Array.isArray(existingTeam.roster) ? existingTeam.roster : []).forEach((member) => {
        const profileId = member?.profile_id || member?.profile?.id;
        if (!profileId) return;
        mapping.set(profileId, existingTeam.team_name || 'Team lain');
      });
    });
    return mapping;
  }, [team?.id, teams]);

  const selectedProfileIds = useMemo(() => (
    new Set((values.roster || []).map((profile) => profile?.id).filter(Boolean))
  ), [values.roster]);

  const handleTeamNameChange = (nextValue) => {
    setValues((prev) => ({
      ...prev,
      team_name: nextValue,
    }));
    if (formError) setFormError('');
  };

  const handleSeedChange = (nextValue) => {
    setValues((prev) => ({
      ...prev,
      seed_number: nextValue,
    }));
    if (formError) setFormError('');
  };

  const handleAddProfile = (profile) => {
    if (!profile?.id || selectedProfileIds.has(profile.id) || values.roster.length >= TOURNAMENT_TEAM_ROSTER_SIZE) return;
    if (assignedProfileMap.has(profile.id)) return;

    setValues((prev) => ({
      ...prev,
      roster: [...prev.roster, toProfileSnapshot(profile)],
    }));
    if (formError) setFormError('');
  };

  const handleRemoveProfile = (profileId) => {
    setValues((prev) => ({
      ...prev,
      roster: prev.roster.filter((profile) => profile.id !== profileId),
    }));
    if (formError) setFormError('');
  };

  const moveRosterProfile = (profileId, direction) => {
    setValues((prev) => {
      const nextRoster = [...prev.roster];
      const currentIndex = nextRoster.findIndex((profile) => profile.id === profileId);
      if (currentIndex < 0) return prev;
      const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
      if (targetIndex < 0 || targetIndex >= nextRoster.length) return prev;
      const [selectedProfile] = nextRoster.splice(currentIndex, 1);
      nextRoster.splice(targetIndex, 0, selectedProfile);
      return {
        ...prev,
        roster: nextRoster,
      };
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const trimmedTeamName = String(values.team_name || '').trim();
    const profileIds = values.roster.map((profile) => profile?.id).filter(Boolean);

    if (!trimmedTeamName) {
      setFormError('Nama team wajib diisi.');
      return;
    }

    if (profileIds.length !== TOURNAMENT_TEAM_ROSTER_SIZE) {
      setFormError(`Setiap team mesti mempunyai tepat ${TOURNAMENT_TEAM_ROSTER_SIZE} pemain aktif.`);
      return;
    }

    await onSubmit({
      team_name: trimmedTeamName,
      seed_number: normalizeTournamentTeamSeedNumber(values.seed_number),
      profile_ids: profileIds,
    });
  };

  const isCreateBlocked = mode === 'create' && Number(maxTeams || 0) > 0 && (Array.isArray(teams) ? teams.length : 0) >= Number(maxTeams || 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4"
      onClick={() => {
        if (!isSubmitting) onCancel();
      }}
    >
      <div
        className="w-full max-w-5xl"
        onClick={(event) => event.stopPropagation()}
      >
        <Card className="border-primary/30 shadow-xl">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle className="text-base">
                  {mode === 'edit' ? 'Kemaskini Team Roster' : 'Tambah Team Baru'}
                </CardTitle>
                <CardDescription>
                  Team tournament v1 menggunakan tepat {TOURNAMENT_TEAM_ROSTER_SIZE} pemain aktif. Tiada bench atau substitution dalam phase ini.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full"
                onClick={onCancel}
                disabled={isSubmitting}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>

          <CardContent className="max-h-[84vh] overflow-y-auto">
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2 sm:col-span-2">
                      <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Nama Team
                      </label>
                      <Input
                        value={values.team_name}
                        onChange={(event) => handleTeamNameChange(event.target.value)}
                        placeholder="Contoh: RareBits Wolves"
                        disabled={isSubmitting}
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Seed (optional)
                      </label>
                      <Input
                        type="number"
                        min="1"
                        value={values.seed_number}
                        onChange={(event) => handleSeedChange(event.target.value)}
                        placeholder="Contoh: 1"
                        disabled={isSubmitting}
                      />
                    </div>

                    <div className="rounded-xl border bg-muted/10 p-3 text-sm">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Roster Progress
                      </p>
                      <p className="mt-2 inline-flex items-center gap-2 text-base font-semibold">
                        <Users className="h-4 w-4 text-primary" />
                        {values.roster.length}/{TOURNAMENT_TEAM_ROSTER_SIZE} pemain dipilih
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Hanya roster lengkap boleh disimpan.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border bg-muted/10 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Active Roster
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Susun urutan pemain ikut peranan team jika perlu.
                        </p>
                      </div>
                      <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                        {values.roster.length}/{TOURNAMENT_TEAM_ROSTER_SIZE}
                      </span>
                    </div>

                    <div className="mt-3 space-y-2">
                      {Array.from({ length: TOURNAMENT_TEAM_ROSTER_SIZE }, (_, index) => {
                        const profile = values.roster[index] || null;

                        return (
                          <div
                            key={`roster-slot-${index + 1}`}
                            className="flex items-center justify-between gap-3 rounded-xl border bg-white p-3"
                          >
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Slot {index + 1}
                              </p>
                              {profile ? (
                                <div className="mt-1 min-w-0">
                                  <p className="truncate text-sm font-semibold text-foreground">{profile.ign}</p>
                                  <p className="truncate text-xs text-muted-foreground">
                                    {profile.full_name || 'Nama belum diisi'}
                                    {profile.phone_number ? ` · ${profile.phone_number}` : ''}
                                  </p>
                                </div>
                              ) : (
                                <p className="mt-1 text-sm text-muted-foreground">Pilih pemain dari registry.</p>
                              )}
                            </div>

                            {profile ? (
                              <div className="flex shrink-0 items-center gap-1">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8"
                                  onClick={() => moveRosterProfile(profile.id, 'up')}
                                  disabled={isSubmitting || index === 0}
                                >
                                  <ArrowUp className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8"
                                  onClick={() => moveRosterProfile(profile.id, 'down')}
                                  disabled={isSubmitting || index === values.roster.length - 1}
                                >
                                  <ArrowDown className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 rounded-full"
                                  onClick={() => handleRemoveProfile(profile.id)}
                                  disabled={isSubmitting}
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Cari Pemain Berdaftar
                    </label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={searchTerm}
                        onChange={(event) => setSearchTerm(event.target.value)}
                        placeholder="Cari IGN, nama, atau no. tel"
                        className="pl-9"
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border p-2">
                    <div className="flex items-center justify-between gap-2 px-2 py-1">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Player Registry
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Tap pemain untuk masukkan ke roster team.
                        </p>
                      </div>
                      <Link
                        to="/plugins/tournament/players"
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Buka Registry
                      </Link>
                    </div>

                    <div className="mt-2 max-h-[48vh] space-y-2 overflow-y-auto">
                      {isLoading ? (
                        <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Memuatkan pemain berdaftar...
                        </div>
                      ) : null}

                      {!isLoading && isError ? (
                        <div className="space-y-3 rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700">
                          <p>Gagal memuatkan registry pemain. {error?.message || 'Sila cuba semula.'}</p>
                          <Button type="button" variant="outline" size="sm" onClick={() => refetch()} disabled={isSubmitting}>
                            Cuba lagi
                          </Button>
                        </div>
                      ) : null}

                      {!isLoading && !isError && registryPlayers.length === 0 ? (
                        <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                          Belum ada rekod pemain. Daftar pemain dahulu di halaman registry sebelum buat team roster.
                        </div>
                      ) : null}

                      {!isLoading && !isError && registryPlayers.map((player) => {
                        const isSelected = selectedProfileIds.has(player.id);
                        const assignedTeamName = assignedProfileMap.get(player.id) || null;
                        const canAdd = !isSelected && !assignedTeamName && values.roster.length < TOURNAMENT_TEAM_ROSTER_SIZE;

                        return (
                          <div
                            key={player.id}
                            className={`rounded-xl border p-3 ${
                              isSelected
                                ? 'border-primary bg-primary/10'
                                : assignedTeamName
                                  ? 'border-amber-300 bg-amber-50/80'
                                  : 'border-border bg-background'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                                    {player.ign}
                                  </span>
                                  {player.phone_number ? (
                                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                      <Phone className="h-3.5 w-3.5" />
                                      {player.phone_number}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="mt-2 truncate text-sm text-foreground">
                                  {player.full_name || 'Nama belum diisi'}
                                </p>
                                {assignedTeamName ? (
                                  <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                                    <Shield className="h-3.5 w-3.5" />
                                    Sudah digunakan dalam team {assignedTeamName}
                                  </p>
                                ) : null}
                              </div>

                              <Button
                                type="button"
                                size="sm"
                                variant={isSelected ? 'outline' : 'default'}
                                className={isSelected ? '' : 'brand-gradient brand-gradient-hover text-white'}
                                onClick={() => {
                                  if (isSelected) {
                                    handleRemoveProfile(player.id);
                                    return;
                                  }
                                  handleAddProfile(player);
                                }}
                                disabled={isSubmitting || (!isSelected && !canAdd)}
                              >
                                {isSelected ? (
                                  'Remove'
                                ) : (
                                  <>
                                    <Plus className="mr-1.5 h-4 w-4" />
                                    Add
                                  </>
                                )}
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {formError ? (
                <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {formError}
                </div>
              ) : null}

              {isCreateBlocked ? (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  Max teams untuk tournament ini sudah dicapai. Padam team sedia ada dahulu jika mahu menambah yang baru.
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
                <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="brand-gradient brand-gradient-hover text-white"
                  disabled={isSubmitting || isCreateBlocked}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : mode === 'edit' ? (
                    'Save Team'
                  ) : (
                    'Create Team'
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default TournamentTeamFormModal;
