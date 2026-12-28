import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useTournamentParticipantProfiles } from '@/plugins/tournament/hooks/useTournamentPlugin';
import { AlertTriangle, Loader2, Phone, Search, User, X } from 'lucide-react';

const ParticipantProfileMergeModal = ({
  sourceProfile,
  userId,
  onCancel,
  onSubmit,
  isSubmitting = false,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedTargetId, setSelectedTargetId] = useState('');

  const {
    data: candidateProfiles = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useTournamentParticipantProfiles({
    userId,
    searchTerm,
    limit: 8,
    enabled: Boolean(userId),
  });

  useEffect(() => {
    setSearchTerm('');
    setSelectedTargetId('');
  }, [sourceProfile?.id]);

  const candidates = useMemo(() => (
    (Array.isArray(candidateProfiles) ? candidateProfiles : [])
      .filter((profile) => profile?.id && profile.id !== sourceProfile?.id)
  ), [candidateProfiles, sourceProfile?.id]);

  const selectedTarget = useMemo(() => (
    candidates.find((profile) => profile.id === selectedTargetId) || null
  ), [candidates, selectedTargetId]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!selectedTarget?.id || isSubmitting) return;
    await onSubmit(selectedTarget);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4"
      onClick={() => {
        if (!isSubmitting) onCancel();
      }}
    >
      <div
        className="w-full max-w-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <Card className="border-primary/30 shadow-xl">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle className="text-base">
                  Gabung Rekod Pemain
                </CardTitle>
                <CardDescription>
                  Pilih rekod sasaran yang akan kekal sebagai profil utama. Snapshot tournament lama tidak diubah.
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

          <CardContent className="max-h-[82vh] overflow-y-auto">
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-sm text-amber-900">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-medium">Peraturan merge</p>
                    <ul className="space-y-1 text-xs leading-5 text-amber-900/90">
                      <li>IGN sasaran kekal sebagai profil utama.</li>
                      <li>Snapshot participant dalam tournament lama tidak akan ditulis semula.</li>
                      <li>Merge akan diblok jika kedua-dua profil sudah digunakan dalam tournament yang sama.</li>
                    </ul>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border bg-muted/10 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Rekod Sumber
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-sm font-semibold text-primary">
                    {sourceProfile?.ign || '-'}
                  </span>
                  {sourceProfile?.full_name ? (
                    <span className="text-sm text-muted-foreground">{sourceProfile.full_name}</span>
                  ) : null}
                  {sourceProfile?.phone_number ? (
                    <span className="text-sm text-muted-foreground">{sourceProfile.phone_number}</span>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Cari Rekod Sasaran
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

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Pilih Profil Utama
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Tap kad untuk pilih
                  </p>
                </div>

                <div className="max-h-[38vh] space-y-2 overflow-y-auto rounded-xl border p-2">
                  {isLoading ? (
                    <div className="flex items-center gap-2 px-2 py-6 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Memuatkan rekod pemain...
                    </div>
                  ) : null}

                  {!isLoading && isError ? (
                    <div className="space-y-3 rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700">
                      <p>Gagal memuatkan rekod pemain. {error?.message || 'Sila cuba semula.'}</p>
                      <Button type="button" variant="outline" size="sm" onClick={() => refetch()} disabled={isSubmitting}>
                        Cuba lagi
                      </Button>
                    </div>
                  ) : null}

                  {!isLoading && !isError && candidates.length === 0 ? (
                    <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                      Tiada rekod sasaran lain dijumpai.
                    </div>
                  ) : null}

                  {!isLoading && !isError && candidates.map((candidate) => {
                    const isSelected = candidate.id === selectedTargetId;

                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          isSelected
                            ? 'border-primary bg-primary/10 shadow-sm'
                            : 'border-border bg-background hover:border-primary/40 hover:bg-muted/30'
                        }`}
                        onClick={() => setSelectedTargetId(candidate.id)}
                        disabled={isSubmitting}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                                {candidate.ign}
                              </span>
                              {candidate.player_title ? (
                                <span className="truncate text-xs text-muted-foreground">{candidate.player_title}</span>
                              ) : null}
                            </div>
                            <div className="mt-2 space-y-1 text-sm text-foreground">
                              <p className="inline-flex items-center gap-2">
                                <User className="h-3.5 w-3.5 text-muted-foreground" />
                                {candidate.full_name || 'Nama belum diisi'}
                              </p>
                              <p className="inline-flex items-center gap-2">
                                <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                                {candidate.phone_number || 'Tiada no. tel'}
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right text-xs text-muted-foreground">
                            <p>Joined {candidate.joined_tournaments || 0}x</p>
                            <p>Crown {candidate.champion_count || 0}</p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedTarget ? (
                <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm">
                  <p className="font-medium text-foreground">
                    Sasaran dipilih: {selectedTarget.ign}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    Rekod sumber akan dipadam selepas merge berjaya. Profil sasaran akan disegarkan semula untuk history, gamify, dan badges.
                  </p>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
                <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="brand-gradient brand-gradient-hover text-white"
                  disabled={isSubmitting || !selectedTarget?.id}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Menggabungkan...
                    </>
                  ) : (
                    'Gabung Profil'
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

export default ParticipantProfileMergeModal;
