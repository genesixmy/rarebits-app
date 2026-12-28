import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  useCreateTournamentTeam,
  useDeleteTournamentTeam,
  useLatestTournamentTeamBracketRun,
  useTournamentTeamGroupStageSummary,
  useTournamentTeams,
  useUpdateTournamentTeam,
} from '@/plugins/tournament/hooks/useTournamentPlugin';
import {
  TEAM_TOURNAMENT_FOUNDATION_NOTE,
  TOURNAMENT_TEAM_ROSTER_SIZE,
  getTournamentTeamStatusLabel,
  isTournamentTeamReady,
} from '@/plugins/tournament/config/tournamentTeams.js';
import TournamentTeamFormModal from '@/plugins/tournament/components/teams/TournamentTeamFormModal';
import toast from 'react-hot-toast';
import { Edit3, Loader2, Plus, Shield, Trash2 } from 'lucide-react';

const teamStatusClassMap = {
  draft: 'border-slate-300 bg-slate-100 text-slate-700',
  ready: 'border-emerald-300 bg-emerald-50 text-emerald-700',
};

const TournamentTeamsSection = ({
  tournamentId,
  userId,
  tournament,
  groupStage = null,
}) => {
  const {
    data: teams = [],
    isLoading,
    isError,
    error,
  } = useTournamentTeams({
    tournamentId,
    userId,
  });
  const { data: latestTeamRun } = useLatestTournamentTeamBracketRun({
    tournamentId,
    userId,
    enabled: Boolean(tournamentId && userId),
  });
  const { data: teamGroupSummary } = useTournamentTeamGroupStageSummary({
    tournamentId,
    stageId: groupStage?.id,
    userId,
    enabled: Boolean(groupStage?.id && tournamentId && userId),
  });
  const createTeamMutation = useCreateTournamentTeam({ tournamentId, userId });
  const updateTeamMutation = useUpdateTournamentTeam({ tournamentId, userId });
  const deleteTeamMutation = useDeleteTournamentTeam({ tournamentId, userId });

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState(null);

  const readyTeamsCount = useMemo(() => (
    (Array.isArray(teams) ? teams : []).filter((team) => isTournamentTeamReady(team)).length
  ), [teams]);

  const rosteredPlayersCount = useMemo(() => (
    (Array.isArray(teams) ? teams : []).reduce((total, team) => total + Number(team?.roster_count || 0), 0)
  ), [teams]);
  const isRosterLocked = Boolean(latestTeamRun?.id)
    || Number(teamGroupSummary?.readiness?.totalMatches || 0) > 0;
  const canCreateMoreTeams = Number(tournament?.max_players || 0) <= 0
    || teams.length < Number(tournament?.max_players || 0);

  const handleOpenCreate = () => {
    setEditingTeam(null);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (team) => {
    setEditingTeam(team);
    setIsFormOpen(true);
  };

  const handleCloseForm = () => {
    if (createTeamMutation.isPending || updateTeamMutation.isPending) return;
    setEditingTeam(null);
    setIsFormOpen(false);
  };

  const handleSaveTeam = async (values) => {
    try {
      if (editingTeam?.id) {
        await updateTeamMutation.mutateAsync({
          teamId: editingTeam.id,
          values,
        });
        toast.success('Team berjaya dikemaskini.');
      } else {
        await createTeamMutation.mutateAsync(values);
        toast.success('Team berjaya dicipta.');
      }
      handleCloseForm();
    } catch (submissionError) {
      toast.error(submissionError?.message || 'Gagal menyimpan team.');
    }
  };

  const handleDeleteTeam = async (team) => {
    const shouldDelete = window.confirm(`Padam team ${team?.team_name || 'ini'}?`);
    if (!shouldDelete) return;

    try {
      await deleteTeamMutation.mutateAsync(team.id);
      toast.success('Team berjaya dipadam.');
    } catch (deletionError) {
      toast.error(deletionError?.message || 'Gagal memadam team.');
    }
  };

  return (
    <div className="space-y-4">
      <Card className="border-primary/20">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Teams</CardTitle>
              <CardDescription>
                Setup roster team menggunakan registry pemain sedia ada.
              </CardDescription>
            </div>
            <Button
              type="button"
              className="brand-gradient brand-gradient-hover text-white"
              onClick={handleOpenCreate}
              disabled={createTeamMutation.isPending || updateTeamMutation.isPending || deleteTeamMutation.isPending || !canCreateMoreTeams || isRosterLocked}
            >
              <Plus className="mr-2 h-4 w-4" />
              Tambah Team
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary">
            {TEAM_TOURNAMENT_FOUNDATION_NOTE}
          </div>

          <div className="grid gap-3 md:grid-cols-4">
            <div className="rounded-xl border bg-white p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Configured Teams</p>
              <p className="mt-2 text-2xl font-semibold">{teams.length}</p>
            </div>
            <div className="rounded-xl border bg-white p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Ready Rosters</p>
              <p className="mt-2 text-2xl font-semibold">{readyTeamsCount}</p>
            </div>
            <div className="rounded-xl border bg-white p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Rostered Players</p>
              <p className="mt-2 text-2xl font-semibold">{rosteredPlayersCount}</p>
            </div>
            <div className="rounded-xl border bg-white p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Max Teams</p>
              <p className="mt-2 text-2xl font-semibold">{tournament?.max_players ?? '-'}</p>
            </div>
          </div>

          <div className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
            Team members diambil daripada <Link to="/plugins/tournament/players" className="font-medium text-primary hover:underline">registry pemain</Link>. Setiap team mesti mempunyai tepat {TOURNAMENT_TEAM_ROSTER_SIZE} pemain aktif dan seorang pemain tidak boleh berada dalam dua team untuk tournament yang sama.
          </div>

          {!canCreateMoreTeams ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Max teams untuk tournament ini sudah dicapai. Padam team sedia ada dahulu jika mahu menambah yang baru.
            </div>
          ) : null}

          {isRosterLocked ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Roster team dikunci selepas team group matches atau bracket structure dijana. Untuk phase ini, roster tidak boleh diubah lagi selepas engine tournament team dimulakan.
            </div>
          ) : null}
        </CardContent>
      </Card>

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuatkan senarai team...
          </CardContent>
        </Card>
      ) : null}

      {!isLoading && isError ? (
        <Card className="border-rose-300">
          <CardContent className="py-6 text-sm text-rose-700">
            Gagal memuatkan team tournament. {error?.message || 'Sila cuba semula.'}
          </CardContent>
        </Card>
      ) : null}

      {!isLoading && !isError && teams.length === 0 ? (
        <Card className="border-dashed border-primary/30">
          <CardContent className="space-y-2 py-10 text-center">
            <p className="text-base font-semibold">Belum ada team</p>
            <p className="text-sm text-muted-foreground">
              Tambah team dan susun roster 5 pemain untuk mula setup tournament mode team.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {!isLoading && !isError && teams.length > 0 ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {teams.map((team) => {
            const statusKey = String(team?.status || 'draft').toLowerCase();
            return (
              <Card key={team.id} className="border-primary/20">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <CardTitle className="text-base">{team.team_name}</CardTitle>
                      <CardDescription className="mt-1 flex flex-wrap items-center gap-2">
                        {team.seed_number ? (
                          <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                            Seed #{team.seed_number}
                          </span>
                        ) : null}
                        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${teamStatusClassMap[statusKey] || teamStatusClassMap.draft}`}>
                          {getTournamentTeamStatusLabel(statusKey)}
                        </span>
                      </CardDescription>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenEdit(team)}
                        disabled={createTeamMutation.isPending || updateTeamMutation.isPending || deleteTeamMutation.isPending || isRosterLocked}
                      >
                        <Edit3 className="mr-2 h-4 w-4" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-rose-600 hover:text-rose-700"
                        onClick={() => handleDeleteTeam(team)}
                        disabled={createTeamMutation.isPending || updateTeamMutation.isPending || deleteTeamMutation.isPending || isRosterLocked}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(Array.isArray(team.roster) ? team.roster : []).map((member, index) => (
                      <div key={member.id || `${team.id}-member-${index + 1}`} className="rounded-xl border bg-muted/10 p-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Player {index + 1}
                        </p>
                        <p className="mt-1 text-sm font-semibold text-foreground">
                          {member?.profile?.ign || 'Unknown'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {member?.profile?.full_name || 'Nama belum diisi'}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-3 text-sm text-cyan-800">
                    <div className="flex items-start gap-2">
                      <Shield className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-medium">Team roster ready</p>
                        <p className="mt-1 text-xs leading-5 text-cyan-800/90">
                          Gunakan ruang ini untuk setup team names, seed, dan roster sebelum generate team bracket atau team group matches. Selepas engine bermula, roster akan dikunci.
                        </p>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}

      {isFormOpen ? (
        <TournamentTeamFormModal
          userId={userId}
          team={editingTeam}
          teams={teams}
          maxTeams={tournament?.max_players}
          onCancel={handleCloseForm}
          onSubmit={handleSaveTeam}
          isSubmitting={createTeamMutation.isPending || updateTeamMutation.isPending}
        />
      ) : null}
    </div>
  );
};

export default TournamentTeamsSection;
