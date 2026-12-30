import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { contactLabels, policyLabels } from './website';

async function publication(owner, args = {}) {
  const { data, error } = await supabase.rpc('vault_publish_website_v1', { p_owner: owner, ...args });
  if (error) throw error;
  return data;
}

export default function WebsitePublication({ owner, visible, active, blocked, view, draft, business, revision, retry }) {
  const cache = useQueryClient();
  const key = ['vault-publication', owner];
  const [review, setReview] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const status = useQuery({
    queryKey: key, queryFn: () => publication(owner), enabled: visible, gcTime: 0, staleTime: 0, retry: false,
  });
  if (!status.data || status.isError) return status.isError
    ? <div role="alert">Status penerbitan tidak tersedia. <Button type="button" onClick={() => status.refetch()}>Cuba lagi</Button></div>
    : <p role="status">Menyemak penerbitan…</p>;

  const published = status.data.revision;
  function confirm(action) {
    const identity = { name: view.name, logo: view.logo || null };
    for (const key of Object.keys(contactLabels)) {
      identity[key] = draft[key] ? business[key]?.trim() || null : null;
    }
    setMessage('');
    setReview({ action, identity, revision, version: status.data.version, draft, products: view.featured.filter(Boolean) });
  }
  async function apply() {
    setBusy(true);
    const publishing = review.action === 'publish';
    try {
      const result = await publication(owner, {
        p_action: review.action, p_version: review.version,
        ...(publishing && { p_revision: review.revision, p_identity: review.identity }),
      });
      await cache.cancelQueries({ queryKey: key });
      cache.setQueryData(key, result);
      setMessage(publishing ? 'Laman diterbitkan. Muat semula kedai ujian untuk melihat perubahan.'
        : 'Paparan asas dipulihkan. Draf dan senarai produk dikekalkan.');
    } catch (error) {
      setMessage(error.message === 'VAULT_PROFILE_CHANGED'
        ? 'Profil berubah atau logo tidak dapat disahkan. Semak profil dan cuba lagi.'
        : 'Tindakan gagal. Semak versi draf, kelulusan produk dan sambungan sebelum mencuba lagi.');
      status.refetch();
      retry();
    } finally {
      setBusy(false);
      setReview(null);
    }
  }

  return <section className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
    <h2 className="font-semibold">Kedai ujian · {published ? 'Versi ' + published + ' diterbitkan' : 'Belum diterbitkan'}</h2>
    <p className="text-muted-foreground">
      {published && published !== revision && 'Draf terkini belum diterbitkan. '}
      {active ? 'Kedai aktif. ' : 'Paparan hanya tersedia apabila kedai aktif. '}
      Simpan draf dahulu. Semak dan terbitkan semula selepas menukar profil. Kadar penghantaran mengikut tetapan terkini.
    </p>
    {revision > 0 && !view.name && <p>Isi nama kedai atau tetapkan nama perniagaan sebelum menerbitkan.</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={blocked || !revision || !view.name || busy}
        onClick={() => confirm('publish')}>Semak dan terbitkan</Button>
      {published && <Button type="button" variant="outline" disabled={busy}
        onClick={() => confirm('withdraw')}>Pulihkan paparan asas</Button>}
    </div>
    {message && <p role="status">{message}</p>}
    {review && <AlertDialog open onOpenChange={open => { if (!open && !busy) setReview(null); }}>
      <AlertDialogContent className="max-h-[90dvh] w-[94vw] max-w-xl overflow-y-auto break-words rounded-2xl">
        <AlertDialogTitle>{review.action === 'publish' ? 'Terbitkan draf di kedai ujian?' : 'Kembali ke paparan asas?'}</AlertDialogTitle>
        <AlertDialogDescription>
          {review.action === 'publish'
            ? 'Kandungan berikut boleh dibaca oleh pengunjung apabila kedai aktif. Semak butiran peribadi sebelum mengesahkan.'
            : 'Laman kedai akan kembali ke paparan asas. Pelanggan masih boleh melihat produk jika kedai dibuka. Draf anda kekal disimpan.'}
        </AlertDialogDescription>
        {review.action === 'publish' && <div className="space-y-2 whitespace-pre-wrap text-sm">
          {review.identity.logo && <img className="h-14 w-14 object-contain" alt="Logo" src={review.identity.logo} />}
          <strong>{review.identity.name}</strong>
          {Object.entries(contactLabels).map(([key, label]) => <p key={key}>{label} · {review.identity[key] || 'Disembunyikan'}</p>)}
          <div className="space-y-1 border-t pt-2">
            <p>{review.draft.tagline}</p>
            <h3 className="font-semibold">{review.draft.headline || 'Koleksi pilihan'}</h3>
            <p>{review.draft.description}</p>
            <p>{review.draft.button.trim() || 'Terokai koleksi'}</p>
            {review.products.map(p => <p key={p.key}>{p.name}</p>)}
          </div>
          {review.draft.faq.map((q, i) => <div key={i}><strong>{q.question}</strong><p>{q.answer}</p></div>)}
          {Object.entries(policyLabels).map(([k, label]) => review.draft[k] &&
            <div key={k}><strong>{label}</strong><p>{review.draft[k]}</p></div>)}
        </div>}
        <div className="flex flex-wrap justify-end gap-2">
          <AlertDialogCancel disabled={busy} className="mt-0">Batal</AlertDialogCancel>
          <Button type="button" disabled={busy} onClick={apply}>
            {review.action === 'publish' ? 'Terbitkan di kedai ujian' : 'Pulihkan paparan asas'}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>}
  </section>;
}
