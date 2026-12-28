import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/SupabaseAuthContext.jsx';
import ParticipantProfileFormModal from '@/plugins/tournament/components/participants/ParticipantProfileFormModal';
import ParticipantProfileMergeModal from '@/plugins/tournament/components/participants/ParticipantProfileMergeModal';
import TournamentPlayerGamifyPanel from '@/plugins/tournament/components/participants/TournamentPlayerGamifyPanel';
import TournamentPlayerOverviewPanel from '@/plugins/tournament/components/participants/TournamentPlayerOverviewPanel';
import TournamentPlayerProfileSections from '@/plugins/tournament/components/participants/TournamentPlayerProfileSections';
import TournamentPlayerTimelinePanel from '@/plugins/tournament/components/participants/TournamentPlayerTimelinePanel';
import { buildTournamentPlayerProgression } from '@/plugins/tournament/config/playerProfileProgression';
import { buildTournamentPlayerSummary, doesGamifyStatsMatchSummary } from '@/plugins/tournament/config/playerProfileSummary';
import {
  useMergeTournamentParticipantProfiles,
  useSyncTournamentParticipantGamifyState,
  useTournamentParticipantGamifyState,
  useTournamentParticipantProfileDetail,
  useTournamentParticipantProfileHistory,
  useUpdateTournamentParticipantProfile,
} from '@/plugins/tournament/hooks/useTournamentPlugin';
import { ArrowLeft, ArrowRightLeft, Edit, Loader2, Phone, Trophy, User } from 'lucide-react';
import toast from 'react-hot-toast';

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

const toFriendlyError = (error, fallback) => {
  const message = String(error?.message || '').trim();
  if (!message) return fallback;
  if (message.includes('idx_participant_profiles_user_ign_unique') || message.includes('IGN ini sudah wujud')) {
    return 'IGN ini sudah wujud dalam registry pemain.';
  }
  if (message.includes('Pilih rekod sasaran yang berbeza')) {
    return 'Pilih rekod sasaran yang berbeza.';
  }
  if (message.includes('Merge diblok')) {
    return 'Merge diblok kerana kedua-dua profil sudah digunakan dalam tournament yang sama.';
  }
  return message;
};

const TournamentPlayerDetailPage = () => {
  const navigate = useNavigate();
  const { profileId } = useParams();
  const { user } = useAuth();
  const userId = user?.id;
  const [editingProfile, setEditingProfile] = useState(null);
  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const [activityDateFilter, setActivityDateFilter] = useState('all');

  const {
    data: profile,
    isLoading: isLoadingProfile,
    isError: isProfileError,
    error: profileError,
  } = useTournamentParticipantProfileDetail({
    userId,
    profileId,
  });

  const {
    data: history = [],
    isLoading: isLoadingHistory,
    isError: isHistoryError,
    error: historyError,
  } = useTournamentParticipantProfileHistory({
    userId,
    profileId,
    enabled: Boolean(profileId),
  });
  const {
    data: gamifyState,
    isLoading: isLoadingGamify,
    isError: isGamifyError,
    error: gamifyError,
  } = useTournamentParticipantGamifyState({
    userId,
    profileId,
    enabled: Boolean(profileId),
  });

  const updateProfileMutation = useUpdateTournamentParticipantProfile({ userId });
  const mergeProfilesMutation = useMergeTournamentParticipantProfiles({ userId });
  const syncGamifyMutation = useSyncTournamentParticipantGamifyState({ userId });
  const playerSummary = useMemo(() => (
    buildTournamentPlayerSummary({
      history,
      profile,
    })
  ), [history, profile]);
  const gamifyProgression = gamifyState?.stats
    ? buildTournamentPlayerProgression(gamifyState.stats)
    : null;

  useEffect(() => {
    if (!profile?.id || isLoadingHistory || isLoadingGamify || isGamifyError || syncGamifyMutation.isPending) {
      return;
    }

    const hasStats = Boolean(gamifyState?.stats);
    const hasBadges = Array.isArray(gamifyState?.badges) && gamifyState.badges.length > 0;
    const isStatsAligned = hasStats && doesGamifyStatsMatchSummary(gamifyState.stats, playerSummary);
    const shouldSync = !hasStats || !isStatsAligned || (history.length > 0 && !hasBadges);

    if (!shouldSync) return;

    syncGamifyMutation.mutate({
      profileIds: [profile.id],
    });
  }, [
    gamifyState?.badges,
    gamifyState?.stats,
    history.length,
    isGamifyError,
    isLoadingGamify,
    isLoadingHistory,
    playerSummary,
    profile?.id,
    syncGamifyMutation.isPending,
    syncGamifyMutation.mutate,
  ]);

  const handleSaveProfile = async (values) => {
    if (!editingProfile?.id) return;

    try {
      await updateProfileMutation.mutateAsync({
        profileId: editingProfile.id,
        values,
      });
      toast.success('Rekod pemain dikemaskini.');
      setEditingProfile(null);
    } catch (error) {
      toast.error(toFriendlyError(error, 'Gagal mengemaskini rekod pemain.'));
    }
  };

  const handleMergeProfile = async (targetProfile) => {
    if (!profile?.id || !targetProfile?.id) return;

    try {
      const result = await mergeProfilesMutation.mutateAsync({
        sourceProfileId: profile.id,
        targetProfileId: targetProfile.id,
      });

      toast.success(`Rekod pemain digabung ke ${targetProfile.ign}.`);
      setIsMergeOpen(false);
      navigate(`/plugins/tournament/players/${result.target_profile_id}`, { replace: true });
    } catch (error) {
      toast.error(toFriendlyError(error, 'Gagal menggabungkan rekod pemain.'));
    }
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <Button asChild variant="ghost" className="h-auto pl-0 text-sm">
        <Link to="/plugins/tournament/players" className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Registry Pemain
        </Link>
      </Button>

      {isLoadingProfile ? (
        <Card>
          <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuatkan detail pemain...
          </CardContent>
        </Card>
      ) : null}

      {!isLoadingProfile && isProfileError ? (
        <Card className="border-rose-300">
          <CardContent className="py-6 text-sm text-rose-700">
            Gagal memuatkan detail pemain. {profileError?.message || 'Sila cuba semula.'}
          </CardContent>
        </Card>
      ) : null}

      {!isLoadingProfile && !isProfileError && !profile ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Rekod pemain tidak dijumpai.
          </CardContent>
        </Card>
      ) : null}

      {!isLoadingProfile && !isProfileError && profile ? (
        <>
          <Card className="overflow-hidden border-primary/20">
            <CardHeader className="space-y-3 p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-xl font-bold text-foreground sm:text-2xl">{profile.ign}</h1>
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
                    Tournament Player
                  </span>
                </div>
                <div className="mt-2 flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                  <span className="inline-flex items-center gap-2">
                    <User className="h-4 w-4 text-primary" />
                    {profile.full_name || 'Nama belum diisi'}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <Phone className="h-4 w-4 text-primary" />
                    {profile.phone_number || 'Tiada no. tel'}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <Trophy className="h-4 w-4 text-primary" />
                    Joined {profile.joined_tournaments || 0}x
                  </span>
                </div>
              </div>

              <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full sm:w-auto"
                  onClick={() => setIsMergeOpen(true)}
                >
                  <ArrowRightLeft className="mr-2 h-4 w-4" />
                  Gabung Profil
                </Button>
                <Button type="button" size="sm" className="w-full sm:w-auto" onClick={() => setEditingProfile(profile)}>
                  <Edit className="mr-2 h-4 w-4" />
                  Sunting Profil
                </Button>
              </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <div className="col-span-2 rounded-lg border bg-muted/10 p-3 sm:col-span-1">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">IGN</p>
                <p className="mt-1 text-base font-semibold">{profile.ign}</p>
              </div>
              <div className="rounded-lg border bg-muted/10 p-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Last Joined</p>
                <p className="mt-1 text-sm font-semibold leading-6">{formatDateLabel(profile.last_joined_at)}</p>
              </div>
              <div className="rounded-lg border bg-muted/10 p-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Created</p>
                <p className="mt-1 text-sm font-semibold leading-6">{formatDateLabel(profile.created_at)}</p>
              </div>
              </div>
            </CardHeader>
          </Card>

          <Tabs defaultValue="overview" className="space-y-3 sm:space-y-4">
            <TabsList className="grid h-auto w-full grid-cols-4 rounded-xl bg-cyan-50/70 p-1">
              <TabsTrigger value="overview" className="rounded-lg px-2 py-2 text-xs sm:text-sm">Overview</TabsTrigger>
              <TabsTrigger value="gamify" className="rounded-lg px-2 py-2 text-xs sm:text-sm">Gamify</TabsTrigger>
              <TabsTrigger value="history" className="rounded-lg px-2 py-2 text-xs sm:text-sm">History</TabsTrigger>
              <TabsTrigger value="timeline" className="rounded-lg px-2 py-2 text-xs sm:text-sm">Timeline</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="mt-0 space-y-4">
              <TournamentPlayerOverviewPanel
                profile={profile}
                playerSummary={playerSummary}
              />
            </TabsContent>

            <TabsContent value="gamify" className="mt-0">
              <TournamentPlayerGamifyPanel
                gamifyState={gamifyState}
                gamifyProgression={gamifyProgression}
                playerSummary={playerSummary}
                isLoading={isLoadingGamify}
                isError={isGamifyError}
                error={gamifyError}
                onRefresh={() => syncGamifyMutation.mutate({ profileIds: [profile.id] })}
                isRefreshing={syncGamifyMutation.isPending}
              />
            </TabsContent>

            <TabsContent value="history" className="mt-0">
              <TournamentPlayerProfileSections
                profile={profile}
                history={history}
                isLoadingHistory={isLoadingHistory}
                isHistoryError={isHistoryError}
                historyError={historyError}
                dateFilter={activityDateFilter}
                onDateFilterChange={setActivityDateFilter}
                hideSummaryCard
              />
            </TabsContent>

            <TabsContent value="timeline" className="mt-0">
              <TournamentPlayerTimelinePanel
                profile={profile}
                history={history}
                badges={gamifyState?.badges || []}
                isLoadingHistory={isLoadingHistory}
                isLoadingGamify={isLoadingGamify}
                isHistoryError={isHistoryError}
                historyError={historyError}
                isGamifyError={isGamifyError}
                gamifyError={gamifyError}
                dateFilter={activityDateFilter}
                onDateFilterChange={setActivityDateFilter}
              />
            </TabsContent>
          </Tabs>
        </>
      ) : null}

      {editingProfile ? (
        <ParticipantProfileFormModal
          profile={editingProfile}
          onCancel={() => setEditingProfile(null)}
          onSubmit={handleSaveProfile}
          isSubmitting={updateProfileMutation.isPending}
        />
      ) : null}

      {profile && isMergeOpen ? (
        <ParticipantProfileMergeModal
          sourceProfile={profile}
          userId={userId}
          onCancel={() => setIsMergeOpen(false)}
          onSubmit={handleMergeProfile}
          isSubmitting={mergeProfilesMutation.isPending}
        />
      ) : null}
    </div>
  );
};

export default TournamentPlayerDetailPage;
