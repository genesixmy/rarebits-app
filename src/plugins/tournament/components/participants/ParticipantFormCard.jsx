import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  CHECK_IN_STATUS,
  CHECK_IN_STATUS_OPTIONS,
  PAYMENT_STATUS,
  PAYMENT_STATUS_OPTIONS,
  REGISTRATION_STATUS,
  REGISTRATION_STATUS_OPTIONS,
} from '@/plugins/tournament/config/participantStatuses';
import { findDuplicateTournamentParticipant } from '@/plugins/tournament/config/participantIdentity';
import { useTournamentParticipantProfiles } from '@/plugins/tournament/hooks/useTournamentPlugin';
import { History, Loader2, Search, Trophy, User, X } from 'lucide-react';

const formatLastJoinedLabel = (value) => {
  if (!value) return '-';

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '-';

  return parsed.toLocaleDateString('ms-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

export const getInitialParticipantFormValues = (participant = null) => ({
  display_name: participant?.display_name || '',
  full_name: '',
  phone_number: participant?.phone_number || '',
  registration_status: participant?.registration_status || REGISTRATION_STATUS.REGISTERED,
  payment_status: participant?.payment_status || PAYMENT_STATUS.UNPAID,
  check_in_status: participant?.check_in_status || CHECK_IN_STATUS.NOT_CHECKED_IN,
});

const ParticipantFormCard = ({
  mode = 'create',
  userId,
  initialValues,
  onSubmit,
  onCancel,
  isSubmitting = false,
  className,
  headerAction = null,
  existingParticipants = [],
}) => {
  const [values, setValues] = useState(() => getInitialParticipantFormValues(initialValues));
  const [ignError, setIgnError] = useState('');
  const [profileSearchTerm, setProfileSearchTerm] = useState('');
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [showProfileList, setShowProfileList] = useState(false);
  const deferredProfileSearchTerm = React.useDeferredValue(profileSearchTerm);
  const shouldEnableProfileSearch = mode === 'create' && Boolean(userId);

  const {
    data: profileSuggestions = [],
    isLoading: isProfileSuggestionsLoading,
    isError: isProfileSuggestionsError,
    error: profileSuggestionsError,
    refetch: refetchProfileSuggestions,
  } = useTournamentParticipantProfiles({
    userId,
    searchTerm: deferredProfileSearchTerm,
    limit: 20,
    enabled: shouldEnableProfileSearch,
  });

  useEffect(() => {
    setValues(getInitialParticipantFormValues(initialValues));
    setIgnError('');
    setProfileSearchTerm('');
    setSelectedProfile(null);
    setShowProfileList(false);
  }, [initialValues, mode]);

  const formTitle = useMemo(
    () => (mode === 'edit' ? 'Edit Participant' : 'Add Participant'),
    [mode]
  );

  const formDescription = useMemo(() => (
    mode === 'edit'
      ? 'Kemaskini IGN yang dipaparkan untuk tournament ini dan status peserta.'
      : 'Cari IGN, nama, atau no. tel peserta yang pernah join, atau daftar rekod baru untuk autofill masa depan.'
  ), [mode]);

  const profilePanelTitle = useMemo(() => (
    String(profileSearchTerm || '').trim()
      ? 'Rekod pemain dijumpai'
      : 'Recent players'
  ), [profileSearchTerm]);

  const duplicateParticipant = useMemo(() => {
    const resolvedIgn = String(selectedProfile?.ign || values.display_name || '').trim();
    return findDuplicateTournamentParticipant({
      participants: existingParticipants,
      ign: resolvedIgn,
      profileId: selectedProfile?.id || null,
      excludeParticipantId: initialValues?.id || null,
    });
  }, [existingParticipants, initialValues?.id, selectedProfile, values.display_name]);

  const handleChange = (key, value) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (key === 'display_name' && ignError) {
      setIgnError('');
    }
  };

  const handleSelectProfile = (profile) => {
    setSelectedProfile(profile);
    setValues((prev) => ({
      ...prev,
      display_name: profile?.ign || '',
      full_name: profile?.full_name || '',
      phone_number: profile?.phone_number || '',
    }));
    setProfileSearchTerm(profile?.ign || '');
    setIgnError('');
  };

  const handleClearSelectedProfile = () => {
    setSelectedProfile(null);
    setProfileSearchTerm('');
    setShowProfileList(false);
    setValues((prev) => ({
      ...prev,
      display_name: '',
      full_name: '',
      phone_number: '',
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const resolvedIgn = String(selectedProfile?.ign || values.display_name || '').trim();
    if (!resolvedIgn) {
      setIgnError('IGN wajib diisi.');
      return;
    }
    if (duplicateParticipant?.id) {
      setIgnError('Peserta IGN ini sudah wujud dalam tournament ini.');
      return;
    }

    await onSubmit({
      ...values,
      display_name: resolvedIgn,
      participant_profile_id: selectedProfile?.id || null,
    });
  };

  return (
    <Card className={cn('border-primary/20', className)}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-base">{formTitle}</CardTitle>
            <CardDescription>
              {formDescription}
            </CardDescription>
          </div>
          {headerAction ? (
            <div className="shrink-0">
              {headerAction}
            </div>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="grid gap-4 md:grid-cols-2">
            {mode === 'create' ? (
              <div className="space-y-2 md:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Cari Rekod Pemain
                  </label>
                  {selectedProfile ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={handleClearSelectedProfile}
                      disabled={isSubmitting}
                    >
                      <X className="mr-1 h-3.5 w-3.5" />
                      Tukar
                    </Button>
                  ) : null}
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-500" />
                  <Input
                    value={profileSearchTerm}
                    onChange={(event) => setProfileSearchTerm(event.target.value)}
                    placeholder="Cari IGN, nama, atau no. tel pemain..."
                    className="pl-10"
                    disabled={Boolean(selectedProfile) || isSubmitting}
                  />
                </div>

                {selectedProfile ? (
                  <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-3">
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <User className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{selectedProfile.ign}</p>
                        {selectedProfile.full_name ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Nama: {selectedProfile.full_name}
                          </p>
                        ) : null}
                        {selectedProfile.phone_number ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            No. Tel: {selectedProfile.phone_number}
                          </p>
                        ) : null}
                        <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1 rounded-full border bg-white px-2 py-0.5">
                            <History className="h-3 w-3" />
                            Joined {selectedProfile.joined_tournaments || 0}x
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border bg-white px-2 py-0.5">
                            <Trophy className="h-3 w-3" />
                            Champion {selectedProfile.champion_count || 0}x
                          </span>
                          <span className="inline-flex items-center rounded-full border bg-white px-2 py-0.5">
                            Last joined: {formatLastJoinedLabel(selectedProfile.last_joined_at)}
                          </span>
                          {selectedProfile.latest_result_label ? (
                            <span className="inline-flex items-center rounded-full border bg-white px-2 py-0.5">
                              Latest: {selectedProfile.latest_result_label}
                            </span>
                          ) : null}
                        </div>
                        {selectedProfile.latest_tournament_name ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Last seen: {selectedProfile.latest_tournament_name}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-primary/20 bg-muted/10 p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {profilePanelTitle}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 px-3 text-xs"
                        onClick={() => setShowProfileList((prev) => !prev)}
                        disabled={isSubmitting || (!isProfileSuggestionsLoading && profileSuggestions.length === 0)}
                      >
                        {showProfileList ? 'Sembunyikan pemain berdaftar' : 'Lihat pemain berdaftar'}
                      </Button>
                    </div>

                    {isProfileSuggestionsLoading ? (
                      <div className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Mencari rekod peserta...
                      </div>
                    ) : isProfileSuggestionsError ? (
                      <div className="space-y-2 px-2 py-3">
                        <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                          Gagal memuatkan rekod peserta. {String(profileSuggestionsError?.message || '').trim() || 'Sila cuba semula.'}
                        </div>
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => refetchProfileSuggestions()}
                            disabled={isSubmitting}
                          >
                            Cuba lagi
                          </Button>
                        </div>
                      </div>
                    ) : profileSuggestions.length > 0 ? (
                      showProfileList ? (
                        <div className="mt-2 max-h-[320px] space-y-2 overflow-y-auto pr-1">
                          {profileSuggestions.map((profile) => {
                            const alreadyExists = findDuplicateTournamentParticipant({
                              participants: existingParticipants,
                              ign: profile.ign,
                              profileId: profile.id,
                            });

                            return (
                              <button
                                key={profile.id}
                                type="button"
                                className={cn(
                                  'flex w-full items-center justify-between gap-3 rounded-lg border bg-white px-3 py-2 text-left transition-colors',
                                  alreadyExists
                                    ? 'cursor-not-allowed border-amber-300 bg-amber-50 opacity-80'
                                    : 'hover:border-primary/40 hover:bg-primary/5'
                                )}
                                onClick={() => {
                                  if (alreadyExists) return;
                                  handleSelectProfile(profile);
                                }}
                                disabled={isSubmitting || Boolean(alreadyExists)}
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold">{profile.ign}</p>
                                  {profile.full_name || profile.phone_number ? (
                                    <p className="truncate text-xs text-muted-foreground">
                                      {[profile.full_name, profile.phone_number].filter(Boolean).join(' | ')}
                                    </p>
                                  ) : null}
                                  <p className="text-xs text-muted-foreground">
                                    Joined {profile.joined_tournaments || 0}x
                                    {' | '}
                                    Champion {profile.champion_count || 0}x
                                    {' | '}
                                    Last: {formatLastJoinedLabel(profile.last_joined_at)}
                                  </p>
                                  {profile.latest_result_label || profile.latest_tournament_name ? (
                                    <p className="text-xs text-muted-foreground">
                                      {[profile.latest_result_label ? `Latest: ${profile.latest_result_label}` : null, profile.latest_tournament_name ? `Seen at ${profile.latest_tournament_name}` : null]
                                        .filter(Boolean)
                                        .join(' | ')}
                                    </p>
                                  ) : null}
                                </div>
                                {alreadyExists ? (
                                  <span className="shrink-0 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                                    Sudah ada
                                  </span>
                                ) : (
                                  <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                                    Guna
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="px-2 py-3 text-sm text-muted-foreground">
                          Rekod pemain disorokkan. Klik `Lihat pemain berdaftar` untuk buka senarai.
                        </div>
                      )
                    ) : (
                      <div className="px-2 py-3 text-sm text-muted-foreground">
                        {String(profileSearchTerm || '').trim()
                          ? 'Tiada rekod pemain dijumpai. Anda boleh terus daftar rekod baru di bawah.'
                          : 'Belum ada rekod peserta. Daftar rekod baru untuk mula simpan registry.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}

            <div className="space-y-2 md:col-span-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">IGN</label>
              <Input
                value={values.display_name}
                onChange={(event) => handleChange('display_name', event.target.value)}
                placeholder="Contoh: KhalidX"
                maxLength={8}
                disabled={Boolean(selectedProfile) || isSubmitting}
              />
              {ignError ? (
                <p className="text-xs font-medium text-rose-600">{ignError}</p>
              ) : null}
              {!ignError && duplicateParticipant ? (
                <p className="text-xs font-medium text-amber-700">
                  Peserta IGN ini sudah wujud dalam tournament ini.
                </p>
              ) : null}
              {selectedProfile ? (
                <p className="text-xs text-muted-foreground">
                  IGN ini diambil dari rekod peserta sedia ada.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Maksimum 8 aksara. Bracket akan guna IGN ini sebagai nama paparan pemain.
                </p>
              )}
            </div>

            {mode === 'create' ? (
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Nama (optional)</label>
                <Input
                  value={values.full_name}
                  onChange={(event) => handleChange('full_name', event.target.value)}
                  placeholder="Contoh: Khalid Zainal"
                  disabled={Boolean(selectedProfile) || isSubmitting}
                />
                {selectedProfile ? (
                  <p className="text-xs text-muted-foreground">
                    Nama ini diambil dari rekod peserta sedia ada.
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">No. Tel (optional)</label>
              <Input
                value={values.phone_number}
                onChange={(event) => handleChange('phone_number', event.target.value)}
                placeholder="Contoh: 0123456789"
                inputMode="tel"
                disabled={Boolean(selectedProfile) || isSubmitting}
              />
              {selectedProfile ? (
                <p className="text-xs text-muted-foreground">
                  No. tel ini diambil dari rekod peserta sedia ada.
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Payment Status</label>
              <Select
                value={values.payment_status}
                onChange={(event) => handleChange('payment_status', event.target.value)}
              >
                {PAYMENT_STATUS_OPTIONS.map((option) => (
                  <option key={`payment-${option.value}`} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Check-In Status</label>
              <Select
                value={values.check_in_status}
                onChange={(event) => handleChange('check_in_status', event.target.value)}
              >
                {CHECK_IN_STATUS_OPTIONS.map((option) => (
                  <option key={`checkin-${option.value}`} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-2 md:col-span-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Registration Status</label>
              <Select
                value={values.registration_status}
                onChange={(event) => handleChange('registration_status', event.target.value)}
              >
                {REGISTRATION_STATUS_OPTIONS.map((option) => (
                  <option key={`registration-${option.value}`} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
            <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              className="brand-gradient brand-gradient-hover text-white"
              disabled={isSubmitting || Boolean(duplicateParticipant)}
            >
              {isSubmitting
                ? 'Saving...'
                : duplicateParticipant
                  ? 'Sudah wujud'
                  : (mode === 'edit' ? 'Save Changes' : 'Add Participant')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};

export default ParticipantFormCard;
