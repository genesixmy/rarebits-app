import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/SupabaseAuthContext.jsx';
import ParticipantProfileFormModal from '@/plugins/tournament/components/participants/ParticipantProfileFormModal';
import TournamentPlayerRegistryListPanel from '@/plugins/tournament/components/participants/TournamentPlayerRegistryListPanel';
import {
  useCreateTournamentParticipantProfile,
  useTournamentPlayerRegistry,
} from '@/plugins/tournament/hooks/useTournamentPlugin';
import { Plus, Search, Sparkles, Users } from 'lucide-react';
import toast from 'react-hot-toast';

const toFriendlyError = (error, fallback) => {
  const message = String(error?.message || '').trim();
  if (!message) return fallback;
  if (message.includes('idx_participant_profiles_user_ign_unique') || message.includes('IGN ini sudah wujud')) {
    return 'IGN ini sudah wujud dalam registry pemain.';
  }
  return message;
};

const TournamentPlayersPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const userId = user?.id;
  const [searchTerm, setSearchTerm] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const {
    data: profiles = [],
    isLoading: isLoadingProfiles,
    isError: isProfilesError,
    error: profilesError,
  } = useTournamentPlayerRegistry({
    userId,
    searchTerm,
  });

  const createProfileMutation = useCreateTournamentParticipantProfile({ userId });

  const handleCreateProfile = async (values) => {
    try {
      const createdProfile = await createProfileMutation.mutateAsync(values);
      toast.success('Rekod pemain ditambah.');
      setIsCreateOpen(false);
      if (createdProfile?.id) navigate(`/plugins/tournament/players/${createdProfile.id}`);
    } catch (error) {
      toast.error(toFriendlyError(error, 'Gagal menambah rekod pemain.'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="page-title">Tournament Players</h1>
          <p className="text-sm text-muted-foreground">
            Registry pemain plugin-only untuk update IGN, metadata carian, dan lihat sejarah penyertaan tanpa menyentuh core pelanggan.
          </p>
        </div>
        <Button
          type="button"
          className="brand-gradient brand-gradient-hover text-white"
          onClick={() => {
            setIsCreateOpen(true);
          }}
        >
          <Plus className="mr-2 h-4 w-4" />
          Tambah Rekod Pemain
        </Button>
      </div>

      <Card className="border-primary/20">
        <CardContent className="p-4">
          <div className="space-y-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-500" />
              <Input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className="pl-10"
                placeholder="Cari pemain ikut IGN, nama, atau no. tel..."
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 rounded-full border bg-muted/10 px-2.5 py-1">
                <Users className="h-3.5 w-3.5 text-primary" />
                {profiles.length} pemain
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border bg-primary/5 px-2.5 py-1">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                Tap kad untuk buka halaman individu
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <TournamentPlayerRegistryListPanel
        profiles={profiles}
        searchTerm={searchTerm}
        isLoading={isLoadingProfiles}
        isError={isProfilesError}
        error={profilesError}
        onOpen={(profileId) => navigate(`/plugins/tournament/players/${profileId}`)}
      />

      {isCreateOpen ? (
        <ParticipantProfileFormModal
          profile={null}
          onCancel={() => setIsCreateOpen(false)}
          onSubmit={handleCreateProfile}
          isSubmitting={createProfileMutation.isPending}
        />
      ) : null}
    </div>
  );
};

export default TournamentPlayersPage;
