import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { addresses, addressMessage, inputError, domainStatus, canUseDomain } from './domains.js';

const labels = { reserve: 'Tempah alamat', add: 'Tambah domain', primary: 'Jadikan utama',
  renew: 'Jana kod baharu', detach: 'Tanggalkan domain' };
const localTime = date => new Date(date).toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur' });

export default function Domains({ owner, active, client }) {
  const cache = useQueryClient();
  const key = ['vault-domains', owner];
  const [input, setInput] = useState('');
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [proof, setProof] = useState(null);
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: key, queryFn: async () => (await addresses(client)).directory,
    gcTime: 0, retry: false, refetchInterval: review || busy || proof ? false : 60000,
    refetchOnWindowFocus: !review && !busy && !proof,
  });
  if (isError) return <section className="rounded-xl border p-5 text-sm" role="alert">
    Pengurusan domain belum tersedia. <Button variant="outline" onClick={() => refetch()}>Cuba lagi</Button>
  </section>;
  if (!data) return <p role="status">Memuatkan domain…</p>;

  const reserve = !data.slug;
  const value = input.trim().toLowerCase();
  const enabled = data.configured && !!data.suffix;
  const disabled = !enabled || busy || isFetching;
  const problem = value && inputError(value, data.suffix, reserve);
  const platform = data.domains.find(d => d.kind === 'platform');
  const primary = data.primary_domain_id ? data.domains.find(d => d.id === data.primary_domain_id) : platform;

  function ask(action, domain) {
    setNotice('');
    const fallback = canUseDomain(platform) ? 'Alamat percuma akan menjadi alamat utama.'
      : 'Kedai tidak boleh dicapai sehingga alamat utama aktif.';
    const warnings = {
      reserve: 'Nama ini hanya boleh dipilih sekali. Tempahan tidak membuka kedai secara automatik.',
      add: 'Anda perlu mengesahkan pemilikan sebelum alamat ini boleh digunakan.',
      primary: 'Pautan kedai akan menggunakan alamat ini. Pembeli mungkin perlu log masuk semula.',
      renew: 'Kod lama akan dibatalkan. Simpan kod baharu selepas pengesahan.',
      detach: 'Produk, pelanggan dan pesanan kekal dalam kedai. ' + (domain === primary ? fallback : ''),
    };
    setReview({ action, id: domain?.id, value, revision: data.revision, warning: warnings[action],
      host: domain?.hostname ?? (reserve ? value + '.' + data.suffix : value) });
  }

  async function save() {
    if (disabled || !review) return;
    setBusy(true);
    try {
      const result = await addresses(client, review);
      cache.setQueryData(key, result.directory);
      setProof(result.proof);
      setInput('');
      setNotice('Tetapan domain disimpan.');
    } catch (error) {
      setNotice(addressMessage(error));
      setProof(null);
      await refetch();
    } finally {
      setReview(null);
      setBusy(false);
    }
  }

  return <section className="space-y-4 text-sm">
    <div className="space-y-3 rounded-2xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Globe size={20} />Alamat kedai</h2>
        <Button variant="outline" size="sm" disabled={busy || isFetching} onClick={() => { setProof(null); refetch(); }}>
          <RefreshCw className="mr-2" size={14} />Muat semula</Button>
      </div>
      {!active && <p>Kedai belum dibuka kepada pelanggan. Tetapan domain tidak mengubah status kedai.</p>}
      {!enabled ? <p role="status">Domain platform belum ditetapkan. Pilihan alamat akan tersedia selepas konfigurasi selesai.</p> :
        <form className="space-y-2" onSubmit={e => {
          e.preventDefault();
          if (!disabled && value && !problem) ask(reserve ? 'reserve' : 'add');
        }}>
          <label htmlFor="vault-domain" className="font-medium">{reserve ? 'Alamat percuma' : 'Domain sendiri'}</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="vault-domain" value={input} onChange={e => setInput(e.target.value)} autoCapitalize="none"
              disabled={disabled} spellCheck={false} maxLength={reserve ? 40 : 253} required
              className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2"
              placeholder={reserve ? 'Nama pendek kedai' : 'Contoh kedaisaya.my'} />
            <Button disabled={disabled || !value || !!problem}>{labels[reserve ? 'reserve' : 'add']}</Button>
          </div>
          {problem ? <p className="text-destructive">{problem}</p> : reserve &&
            <p className="break-all text-muted-foreground">{value || 'namakedai'}.{data.suffix} · Nama hanya boleh dipilih sekali.</p>}
        </form>}
      {notice && <p role="status" className="rounded-lg bg-muted p-3">{notice}</p>}
    </div>
    {data.domains.map(domain => {
      const custom = domain.kind === 'custom';
      const pending = domain.state === 'pending';
      const expiry = Date.parse(domain.expires_at);
      const expired = expiry <= Date.now();
      return <article key={domain.id} className="space-y-3 rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="break-all font-semibold">{domain.hostname}</h3>
          {domain === primary && <span className="rounded-full bg-primary/10 px-3 py-1 text-xs text-primary">Utama</span>}
        </div>
        <p>{custom ? 'Domain sendiri' : 'Alamat percuma'} · {domainStatus(domain)}</p>
        {domain.checked_at && <p className="text-muted-foreground">Semakan terakhir · {localTime(domain.checked_at)} (MYT)</p>}
        {domain.state === 'quarantined' && <p>Alamat ini disekat. Hubungi pentadbir untuk semakan pemilikan.</p>}
        {pending && custom && !expired && Number.isFinite(expiry) && <p className="text-muted-foreground">
          Kod sah sehingga {localTime(expiry)} (MYT)</p>}
        {pending && !expired && proof?.id === domain.id && <div className="space-y-2 rounded-lg bg-muted p-3">
          <p>Simpan kod pengesahan TXT ini sebelum meninggalkan tab atau memuat semula. Kod hanya dipaparkan sekali.</p>
          <code className="block select-all break-all">{proof.value}</code>
          <Button variant="outline" size="sm" onClick={() => setProof(null)}>Sembunyikan kod</Button>
        </div>}
        <div className="flex flex-wrap gap-2">
          {canUseDomain(domain) && domain !== primary && <Button disabled={disabled}
            onClick={() => ask('primary', domain)}>{labels.primary}</Button>}
          {custom && pending && <Button variant="outline" disabled={disabled} onClick={() => ask('renew', domain)}>{labels.renew}</Button>}
          {custom && domain.state !== 'quarantined' && <Button variant="outline" className="text-destructive" disabled={disabled}
            onClick={() => ask('detach', domain)}>{labels.detach}</Button>}
        </div>
      </article>;
    })}
    {review && <AlertDialog open onOpenChange={open => { if (!open && !busy) setReview(null); }}>
      <AlertDialogContent>
        <AlertDialogTitle>{labels[review.action]}</AlertDialogTitle>
        <AlertDialogDescription><strong className="mb-2 block break-all">{review.host}</strong>{review.warning}</AlertDialogDescription>
        <div className="flex flex-wrap justify-end gap-2">
          <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
          <Button disabled={disabled} onClick={save}>{busy ? 'Menyimpan…' : 'Sahkan'}</Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>}
  </section>;
}
