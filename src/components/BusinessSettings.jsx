import React, { useEffect, useRef, useState } from 'react';
import { Building2, Loader2, Save, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SwitchToggle } from '@/components/ui/switch-toggle';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/customSupabaseClient';
import { businessFields, businessPatch, businessProfile, marketplaceErrors, marketplaceFields, ownedLogoPath } from '@/lib/businessProfile';

const logos = supabase.storage.from('item_images');

export function BusinessSummary({ settings, onEdit }) {
  const { company_name: name, logo_url: logo, phone, email } = businessProfile(settings);
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-4 p-5">
        {logo ? <img className="h-14 w-14 rounded-lg border bg-white object-contain" src={logo} alt="Logo perniagaan" />
          : <Building2 className="h-8 w-8 text-primary" />}
        <div className="min-w-0 flex-1 basis-48 break-words">
          <p className="text-xs text-muted-foreground">Profil Perniagaan</p>
          <p className="font-semibold">{name || 'Nama perniagaan belum diisi'}</p>
          <p className="text-sm text-muted-foreground">{[phone, email].filter(Boolean).join(' · ')}</p>
        </div>
        <Button type="button" variant="outline" onClick={onEdit}>Urus Profil Perniagaan</Button>
      </CardContent>
    </Card>
  );
}

export default function BusinessSettings({ userId, settings, saveSettings, isSaving }) {
  const { toast } = useToast();
  const [changes, setChanges] = useState({});
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [removeLogo, setRemoveLogo] = useState(false);
  const [busy, setBusy] = useState(false);
  const picker = useRef(null);
  const profile = { ...businessProfile(settings), ...changes };
  const errors = marketplaceErrors(changes);
  const dirty = Boolean(file || removeLogo || Object.keys(changes).length);
  const set = (key, value) => setChanges(previous => ({ ...previous, [key]: value }));
  const logo = removeLogo ? '' : preview || profile.logo_url;

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const chooseLogo = event => {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;
    if (!['image/png', 'image/jpeg'].includes(selected.type)) {
      toast({ variant: 'destructive', title: 'Pilih logo PNG atau JPG.' });
      return;
    }
    setFile(selected);
    setRemoveLogo(false);
  };

  const reset = () => {
    setChanges({});
    setFile(null);
    setPreview('');
    setRemoveLogo(false);
  };

  const save = async event => {
    event.preventDefault();
    if (!dirty || busy || isSaving || Object.keys(errors).length) return;
    setBusy(true);
    try {
      const patch = businessPatch(changes);
      if (file) {
        const ext = file.type === 'image/png' ? 'png' : 'jpg';
        const path = userId + '/business_logos/' + crypto.randomUUID() + '.' + ext;
        const { error } = await logos.upload(path, file, { upsert: false });
        if (error) throw error;
        patch.logo_url = logos.getPublicUrl(path).data.publicUrl;
      } else if (removeLogo) {
        patch.logo_url = null;
      }
      await saveSettings(patch);
      reset();
      toast({ title: 'Profil perniagaan disimpan' });
      // Retire only our previous logo after the profile write is confirmed.
      if ((file || removeLogo) && profile.logo_url) {
        const old = ownedLogoPath(profile.logo_url, logos.getPublicUrl('').data.publicUrl, userId);
        if (old) {
          const result = await logos.remove([old]).catch(() => ({ error: true }));
          if (result.error) toast({ title: 'Logo lama masih berada dalam storan.' });
        }
      }
    } catch {
      toast({ variant: 'destructive', title: 'Profil belum dapat disimpan', description: 'Semak sambungan dan cuba lagi.' });
    } finally {
      setBusy(false);
    }
  };

  const field = ([key, label, placeholder]) => (
    <div key={key}>
      <label htmlFor={key} className="mb-1 block text-sm font-medium">{label}</label>
      <Input id={key} value={profile[key]} placeholder={placeholder} onChange={event => set(key, event.target.value)}
        aria-invalid={!!errors[key]} aria-describedby={errors[key] ? key + '-error' : undefined} />
      {errors[key] && <p id={key + '-error'} role="alert" className="mt-1 text-xs text-red-600">{errors[key]}</p>}
    </div>
  );

  const toggle = (key, label) => (
    <div className="flex items-center gap-3">
      <SwitchToggle id={key} checked={profile[key]} onCheckedChange={checked => set(key, checked)} />
      <label htmlFor={key} className="text-sm font-medium">{label}</label>
    </div>
  );

  return (
    <form onSubmit={save}>
      <fieldset className="min-w-0 space-y-5" disabled={busy || isSaving}>
        <Card>
          <CardHeader>
            <CardTitle>Profil Perniagaan</CardTitle>
            <CardDescription>Invois dan resit menggunakan maklumat ini. Katalog aktif juga boleh memaparkan nama, telefon dan laman web kedai.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">{businessFields.map(field)}</div>
            <div>
              <label htmlFor="address" className="mb-1 block text-sm font-medium">Alamat perniagaan</label>
              <textarea id="address" value={profile.address} onChange={event => set('address', event.target.value)}
                className="min-h-[86px] w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Logo perniagaan</CardTitle>
            <CardDescription>Pilih fail PNG atau JPG. Paparan logo pada cetakan dikawal dalam Invois &amp; Resit.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="grid h-24 w-24 place-items-center overflow-hidden rounded-lg border bg-white">
                {logo ? <img src={logo} alt="Logo perniagaan" className="h-24 w-24 object-contain" /> : <Building2 className="h-8 w-8 text-muted-foreground" />}
              </div>
              <input ref={picker} type="file" accept="image/png,image/jpeg" className="hidden" onChange={chooseLogo} aria-label="Fail logo" />
              <Button type="button" variant="outline" onClick={() => picker.current.click()}>
                <Upload className="mr-2 h-4 w-4" />{logo ? 'Tukar logo' : 'Muat naik logo'}
              </Button>
              {logo && <Button type="button" variant="outline" onClick={() => {
                setFile(null);
                setPreview('');
                setRemoveLogo(!!profile.logo_url);
              }}><Trash2 className="mr-2 h-4 w-4" />Buang logo</Button>}
              {removeLogo && <p className="text-sm" role="status">Logo akan dibuang apabila profil disimpan.</p>}
            </div>
            {toggle('show_logo', 'Papar logo pada katalog awam')}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Pautan marketplace</CardTitle>
            <CardDescription>Isi pautan kedai yang anda gunakan sahaja.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">{marketplaceFields.map(field)}</div>
            {toggle('show_marketplace_links', 'Papar ikon marketplace pada katalog awam')}
          </CardContent>
        </Card>
        <div className="flex flex-wrap justify-end gap-3">
          {dirty && <Button type="button" variant="outline" onClick={reset}>Batalkan perubahan</Button>}
          <Button type="submit" className="brand-gradient brand-gradient-hover text-white" disabled={!dirty || busy || !!Object.keys(errors).length}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Simpan profil
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
