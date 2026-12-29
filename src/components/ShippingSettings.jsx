import React, { useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SwitchToggle } from '@/components/ui/switch-toggle';
import { useToast } from '@/components/ui/use-toast';
import { SHIPPING_ZONES, parseShippingDraft, readSen, shippingDraft, shippingQuote, validShippingPolicy } from '@/lib/shippingPolicy';

const zones = Object.entries(SHIPPING_ZONES);
const price = sen => 'RM' + (sen / 100).toFixed(2);

function MoneyInput({ id, label, value, onChange, error }) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium" htmlFor={id}>{label}</label>
      <Input id={id} type="text" inputMode="decimal" autoComplete="off" value={value} placeholder="0.00"
        onChange={event => onChange(event.target.value)} aria-invalid={!!error}
        aria-describedby={error ? id + '-error' : undefined} />
      {error && <p className="mt-1 text-xs text-red-600" id={id + '-error'} role="alert">{error}</p>}
    </div>
  );
}

function Preview({ policy }) {
  const [amount, setAmount] = useState('');
  const subtotal = readSen(amount);
  const destinations = [...zones, ['pickup', 'Ambil sendiri']];
  const quotes = destinations.map(([key, title]) => ({ key, title, quote: shippingQuote(policy, key, subtotal) }))
    .filter(row => row.quote);
  return (
    <Card className="h-fit xl:sticky xl:top-24">
      <CardHeader>
        <CardTitle>Pratonton caj</CardTitle>
        <CardDescription>Cuba jumlah barang sebelum pos dan cukai. Nilai ujian ini tidak disimpan.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <MoneyInput id="shipping-preview" label="Jumlah barang (RM)" value={amount} onChange={setAmount}
          error={amount && subtotal === null ? 'Masukkan jumlah yang sah.' : ''} />
        <div aria-live="polite" className="space-y-3 text-sm">
          {!policy ? <p>Lengkapkan tetapan untuk menyemak caj.</p>
            : subtotal === null ? <p className="text-muted-foreground">Masukkan jumlah untuk melihat caj setiap kawasan.</p>
            : !quotes.length ? <p>Belum ada kaedah serahan aktif.</p>
            : quotes.map(({ key, title, quote }) => (
              <div key={key} data-quote={key} className="border-t pt-3">
                <div className="flex flex-wrap justify-between gap-2 font-medium">
                  <span>{title}</span>
                  <span className="tabular-nums text-cyan-700">{price(quote.feeSen)}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {quote.reason === 'promotion' && 'Pos percuma · '}Jumlah {price(subtotal + quote.feeSen)}
                </p>
              </div>
            ))}
        </div>
      </CardContent>
    </Card>
  );
}

export default function ShippingSettings({ settings, isSaving, saveSettings }) {
  const { toast } = useToast();
  const [draft, setDraft] = useState(null);
  const [notice, setNotice] = useState('');
  const saved = settings.shipping_policy;
  if (saved != null && !validShippingPolicy(saved)) {
    return <p role="alert">Versi kadar ini tidak disokong. Tetapan asal dikekalkan.</p>;
  }
  const form = draft || shippingDraft(saved);
  const { policy, errors } = parseShippingDraft(form);
  function update(patch) {
    setNotice('');
    setDraft({ ...form, ...patch });
  }
  function updateZone(key, patch) {
    update({ zones: { ...form.zones, [key]: { ...form.zones[key], ...patch } } });
  }
  async function save(event) {
    event.preventDefault();
    if (!draft || !policy || isSaving) return;
    try {
      await saveSettings({ shipping_policy: policy });
      setDraft(null);
      setNotice('Tetapan penghantaran disimpan.');
    } catch (error) {
      toast({ variant: 'destructive', title: 'Tetapan belum disimpan',
        description: error.code === 'PGRST204' ? 'Pangkalan data belum menyokong kadar penghantaran.' : 'Semak sambungan dan cuba lagi.' });
    }
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(17rem,0.5fr)]">
      <form onSubmit={save} className="min-w-0">
        <fieldset disabled={isSaving} className="min-w-0 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Kadar penghantaran</CardTitle>
              <CardDescription>Satu caj tetap bagi setiap pesanan. Pilih kawasan yang diliputi dan masukkan kadar sendiri. Tetapan baharu tidak mengubah invois lama.</CardDescription>
            </CardHeader>
            <CardContent className="divide-y">
              {zones.map(([key, name]) => {
                const zone = form.zones[key];
                return (
                  <div key={key} className="grid items-center gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_11rem]">
                    <div className="flex items-center gap-3">
                      <SwitchToggle id={'ship-' + key} checked={zone.enabled}
                        onCheckedChange={enabled => updateZone(key, { enabled })} />
                      <label className="text-sm font-medium" htmlFor={'ship-' + key}>{name}</label>
                    </div>
                    {zone.enabled || errors[key] ? (
                      <MoneyInput id={'rate-' + key} label="Caj tetap (RM)" value={zone.rate}
                        onChange={rate => updateZone(key, { rate })} error={errors[key]} />
                    ) : <span className="text-sm text-muted-foreground">Tidak aktif</span>}
                  </div>
                );
              })}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <CardTitle><label htmlFor="ship-free">Pos percuma</label></CardTitle>
                <SwitchToggle id="ship-free" checked={form.freeEnabled} onCheckedChange={freeEnabled => update({ freeEnabled })} />
              </div>
              <CardDescription>Jumlah barang mesti melebihi amaun ini. Jika jumlahnya sama, caj tetap masih dikenakan.</CardDescription>
            </CardHeader>
            {(form.freeEnabled || errors.above) && (
              <CardContent className="space-y-4">
                <MoneyInput id="ship-above" label="Percuma apabila melebihi (RM)" value={form.above}
                  onChange={above => update({ above })} error={errors.above} />
                {form.freeEnabled && <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Kawasan yang layak</legend>
                  {zones.filter(([key]) => form.zones[key].enabled).map(([key, name]) => (
                    <label key={key} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" id={'free-' + key} className="h-4 w-4 accent-cyan-600"
                        checked={form.zones[key].free} onChange={event => updateZone(key, { free: event.target.checked })} />
                      {name}
                    </label>
                  ))}
                  {errors.free && <p className="text-xs text-red-600" role="alert">{errors.free}</p>}
                </fieldset>}
              </CardContent>
            )}
          </Card>
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <CardTitle><label htmlFor="ship-pickup">Ambil sendiri · RM0</label></CardTitle>
                <SwitchToggle id="ship-pickup" checked={form.pickup} onCheckedChange={pickup => update({ pickup })} />
              </div>
              <CardDescription>Pilihan untuk kedai dalam talian apabila checkout disambungkan. Jualan walk-in di kaunter kekal tersedia.</CardDescription>
            </CardHeader>
          </Card>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <p className="mr-auto text-sm text-muted-foreground" role="status">
              {draft ? 'Perubahan belum disimpan' : notice || (!saved ? 'Kadar belum ditetapkan' : '')}
            </p>
            {draft && <Button type="button" variant="outline" onClick={() => { setDraft(null); setNotice(''); }}>Batal</Button>}
            <Button className="brand-gradient brand-gradient-hover text-white" type="submit" disabled={!draft || !policy || isSaving}>
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Simpan penghantaran
            </Button>
          </div>
        </fieldset>
      </form>
      <Preview policy={policy} />
    </div>
  );
}
