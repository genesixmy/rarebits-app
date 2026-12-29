import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { findClients, invitation, inviteUrl } from './invitations.js';

const labels = { none: 'Tiada jemputan', linked: 'Akaun dipautkan', pending: 'Menunggu pembeli', expired: 'Jemputan luput' };
const input = 'block w-full rounded-xl border bg-background p-3 text-sm';

function Manage({ client, owner, store, active, configured }) {
  const [link, setLink] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ['vault-invite',owner,store,client.id],
    queryFn: () => invitation(supabase,client.id,'status'), retry: false, gcTime: 0,
  });
  async function change(action) {
    setBusy(true);
    setNotice('');
    setLink('');
    try {
      const result = await invitation(supabase, client.id, action, client.email);
      if (action === 'issue' && result.state === 'pending') setLink(inviteUrl(store,result));
      if (action === 'revoke') setNotice('Jemputan dibatalkan.');
    } catch {
      setNotice('Gagal mengemas kini jemputan. Semak status kedai dan pastikan e-mel pelanggan unik.');
    } finally {
      await query.refetch();
      setBusy(false);
    }
  }
  if (query.isError) return <p role="alert">Status tidak dapat disahkan.
    <Button variant="outline" onClick={() => query.refetch()}>Cuba semula</Button></p>;
  if (!query.data) return <p role="status">Menyemak jemputan…</p>;
  const { state, expires_at, channel } = query.data;
  return <div className="space-y-3 border-t pt-4 text-sm">
    <strong>{labels[state]}</strong>
    {expires_at && <p>Tarikh luput · {new Date(expires_at).toLocaleDateString('ms-MY')} · {channel === 'email' ? 'E-mel' : 'Telefon'}</p>}
    {state !== 'linked' && <>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !active || !configured || !client.email || query.isFetching}
          onClick={() => {
            if (state !== 'pending' || window.confirm('Jana semula pautan dan batalkan jemputan lama?')) change('issue');
          }}>{state === 'pending' ? 'Jana semula pautan' : 'Jana pautan jemputan'}</Button>
        {state === 'pending' && <Button variant="outline" disabled={busy} onClick={() => change('revoke')}>Batalkan jemputan</Button>}
      </div>
      {!client.email && <p>Tambah e-mel pada rekod pelanggan dahulu.</p>}
      {state === 'pending' && link && <div className="space-y-2">
        <p>Pautan tempatan sekali guna. Salin sebelum meninggalkan tab. Jangan hantar kepada pelanggan sebenar.</p>
        <input className={input} aria-label="Pautan jemputan" readOnly value={link} onFocus={e => e.target.select()} />
        <Button variant="outline" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setNotice('Pautan disalin.'); }
          catch { setNotice('Pilih dan salin pautan secara manual.'); }
        }}>Salin pautan</Button>
      </div>}
    </>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}

export default function Invitations({ owner, store, active }) {
  const [term, setTerm] = useState('');
  const [search, setSearch] = useState('');
  const [client, setClient] = useState(null);
  const local = import.meta.env.DEV && window.location.origin === 'http://127.0.0.1:3002' &&
    import.meta.env.VITE_SUPABASE_URL === 'https://wjmuqyzwccaaydpkipnb.supabase.co';
  const configured = local && store && store === import.meta.env.VITE_VAULT_BUYER_STORE;
  const query = useQuery({
    queryKey: ['vault-invite-clients', owner, search],
    queryFn: () => findClients(supabase, owner, search), enabled: !!search, retry: false, gcTime: 0,
  });
  return <section className="max-w-3xl space-y-4 rounded-2xl border bg-card p-5">
    <h2 className="text-xl font-bold">Jemput pelanggan ke Vault</h2>
    <p className="text-sm">Pembeli mengesahkan e-mel sebelum akaun dipautkan. Jemputan luput selepas 30 hari. Rekod pelanggan dan invois kekal.</p>
    {!configured && <p className="rounded-xl bg-muted p-3 text-sm">
      Sambungan akaun pembeli belum diaktifkan untuk kedai ini. Pautan sebenar belum boleh dijana.
      {local && <a className="ml-1 font-medium text-primary underline" target="_blank" rel="noreferrer noopener"
        href="http://127.0.0.1:3103/login">Cuba jemputan rekaan di makmal pembeli</a>}
    </p>}
    {!active && <p className="text-sm">Kedai perlu aktif untuk menjana jemputan. Anda masih boleh menyemak atau membatalkan jemputan.</p>}
    <form className="flex gap-2" onSubmit={e => { e.preventDefault(); setClient(null); setSearch(term.trim()); }}>
      <input value={term} className={input} aria-label="Nama pelanggan" placeholder="Cari nama pelanggan"
        maxLength={80} onChange={e => {setTerm(e.target.value); setClient(null); setSearch('');}} />
      <Button disabled={!term.trim()}>Cari</Button>
    </form>
    {search && !client && <div className="space-y-2 text-sm">
      {query.isError ? <p role="alert">Carian gagal. Cuba semula.</p> : query.isFetching ? <p>Mencari…</p> :
        query.data?.length ? query.data.map(c => <button key={c.id} className="block w-full break-words rounded-xl border p-3 text-left hover:bg-muted"
          onClick={() => setClient(c)}>{c.name} · {c.email || 'Tiada e-mel'}</button>) : <p>Tiada padanan.</p>}
      {query.data?.length === 20 && <p>20 padanan pertama. Perincikan nama jika perlu.</p>}
    </div>}
    {client && <>
      <p className="break-words">{client.name} · {client.email || 'Tiada e-mel'}</p>
      <Manage key={client.id} client={client} owner={owner} store={store} active={active} configured={configured} />
    </>}
  </section>;
}
