import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MAX_TOURNAMENT_IGN_LENGTH } from '@/plugins/tournament/config/participantIdentity';
import { Save, X } from 'lucide-react';

const getInitialValues = (profile = null) => ({
  ign: profile?.ign || '',
  full_name: profile?.full_name || '',
  phone_number: profile?.phone_number || '',
});

const ParticipantProfileFormModal = ({
  profile = null,
  onCancel,
  onSubmit,
  isSubmitting = false,
}) => {
  const [values, setValues] = useState(() => getInitialValues(profile));
  const [ignError, setIgnError] = useState('');

  useEffect(() => {
    setValues(getInitialValues(profile));
    setIgnError('');
  }, [profile]);

  const mode = profile?.id ? 'edit' : 'create';

  const handleChange = (key, value) => {
    setValues((prev) => ({
      ...prev,
      [key]: value,
    }));

    if (key === 'ign' && ignError) {
      setIgnError('');
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const resolvedIgn = String(values.ign || '').trim();
    if (!resolvedIgn) {
      setIgnError('IGN wajib diisi.');
      return;
    }

    await onSubmit({
      ign: resolvedIgn,
      full_name: values.full_name,
      phone_number: values.phone_number,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4"
      onClick={() => {
        if (!isSubmitting) onCancel();
      }}
    >
      <div
        className="w-full max-w-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <Card className="border-primary/30 shadow-xl">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle className="text-base">
                  {mode === 'edit' ? 'Kemaskini Rekod Pemain' : 'Tambah Rekod Pemain'}
                </CardTitle>
                <CardDescription>
                  Registry pemain ini digunakan untuk autofill tournament seterusnya. Perubahan di sini tidak mengubah snapshot bracket lama.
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
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  IGN
                </label>
                <Input
                  value={values.ign}
                  onChange={(event) => handleChange('ign', event.target.value)}
                  placeholder="Contoh: KhalidX"
                  maxLength={MAX_TOURNAMENT_IGN_LENGTH}
                  disabled={isSubmitting}
                />
                {ignError ? (
                  <p className="text-xs font-medium text-rose-600">{ignError}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Maksimum {MAX_TOURNAMENT_IGN_LENGTH} aksara. Tournament baru akan guna IGN ini sebagai snapshot nama pemain.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Nama (optional)
                </label>
                <Input
                  value={values.full_name}
                  onChange={(event) => handleChange('full_name', event.target.value)}
                  placeholder="Contoh: Khalid Zainal"
                  disabled={isSubmitting}
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  No. Tel (optional)
                </label>
                <Input
                  value={values.phone_number}
                  onChange={(event) => handleChange('phone_number', event.target.value)}
                  placeholder="Contoh: 0123456789"
                  inputMode="tel"
                  disabled={isSubmitting}
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
                <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button type="submit" className="brand-gradient brand-gradient-hover text-white" disabled={isSubmitting}>
                  <Save className="mr-2 h-4 w-4" />
                  {mode === 'edit' ? 'Save Changes' : 'Create Player'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default ParticipantProfileFormModal;
