import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { findClients, invitation, invitationContacts, inviteUrl, whatsappDraft } from './invitations.js';

const labels = { none: 'Tiada jemputan', linked: 'Akaun dipautkan', pending: 'Menunggu pembeli', expired: 'Jemputan luput' };
const input = 'block w-full rounded-xl border bg-background p-3 text-sm';

function WhatsAppPreview({ phone, expires, verify }) {
  const [open, setOpen] = useState(false);
  const [warning, setWarning] = useState('');
  const draft = whatsappDraft(phone, expires);

  async function review() {
    setWarning('');
    const { data, isError } = await verify();
    if (isError || data?.state !== 'pending' || data.channel !== 'phone' ||
        data.expires_at !== expires || !whatsappDraft(phone, expires)) {
      setWarning('Jemputan tidak dapat disahkan. Semak status sebelum mencuba lagi.');
      return;
    }
    setOpen(true);
  }

  if (!draft) return <p role="status">Jemputan luput. Jana pautan baharu.</p>;
  return <div className="space-y-3 border-t pt-3">
    <Button variant="outline" aria-expanded={open} onClick={() => open ? setOpen(false) : review()}>
      {open ? 'Tutup pratonton' : 'Jemput melalui WhatsApp'}
    </Button>
    {warning && <p role="alert">{warning}</p>}
    {open && <section aria-label="Pratonton WhatsApp" className="space-y-3 rounded-xl border p-4">
      <p className="font-medium">Penerima · {phone}</p>
      <p className="whitespace-pre-line rounded-xl bg-muted p-3">{draft.message}</p>
      <p className="text-muted-foreground">Draf ujian sahaja. Pautan tempatan tidak disertakan.
        Semak nombor sebelum membuka WhatsApp. Mesej tidak dihantar secara automatik.</p>
      <a className="inline-flex rounded-xl bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800"
        href={draft.href} target="_blank" rel="noopener noreferrer"
        onClick={event => {
          if (!whatsappDraft(phone, expires)) {
            event.preventDefault();
            setOpen(false);
          }
        }}>Buka WhatsApp</a>
    </section>}
  </div>;
}

async function linkRequests(action = 'list', request = null) {
  const { data, error } = await supabase.rpc('vault_link_requests_v1', {
    p_action: action, p_request: request,
  });
  if (error || (action === 'list' ? !Array.isArray(data) :
    data?.state !== (action === 'approve' ? 'linked' : 'rejected'))) throw Error('Request unavailable');
  return data;
}

function LinkRequests({ query, active, onDecision }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function decide(row, approve) {
    const confirmation = approve
      ? `Sudah sahkan identiti melalui nombor asal ${row.phone}? Pautkan ${row.email} kepada ${row.name}?`
      : `Tolak permintaan ${row.email} dan batalkan jemputan ini?`;
    if (busy || !window.confirm(confirmation)) return;
    setBusy(true);
    try {
      await linkRequests(approve ? 'approve' : 'reject', row.id);
      setMessage(approve ? 'Akaun dipautkan. Pembeli boleh log masuk semula.' : 'Permintaan ditolak dan jemputan dibatalkan.');
      onDecision(row.client_id);
    } catch {
      setMessage('Keputusan tidak dapat disahkan. Semak semula permintaan dan butiran pelanggan.');
    } finally {
      await query.refetch();
      setBusy(false);
    }
  }
  return <section className="space-y-3 rounded-xl border p-4 text-sm" aria-label="Permintaan pemautan">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Permintaan pemautan {query.data && `(${query.data.length})`}</h3>
      <Button variant="outline" disabled={busy || query.isFetching} onClick={() => query.refetch()}>Muat semula</Button>
    </div>
    {query.isError ? <p role="alert">Permintaan tidak dapat dimuatkan.</p> :
      !query.data ? <p role="status">Menyemak permintaan…</p> :
      !query.data.length ? <p>Tiada permintaan menunggu kelulusan.</p> : <>
        <p>Hubungi pelanggan melalui nombor asal untuk mengesahkan e-mel sebelum meluluskan. Tolak jika penerima tidak dikenali.</p>
        {query.data.map(row => <article key={row.id} className="space-y-2 break-words border-t pt-3">
          <strong>{row.name}</strong>
          <p>Telefon asal · {row.phone || 'Nombor sudah berubah'}</p>
          <p>E-mel disahkan · {row.email}</p>
          <p>Luput · {new Date(row.expires_at).toLocaleDateString('ms-MY')}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || query.isFetching || !active || !row.phone}
              onClick={() => decide(row, true)}>Luluskan</Button>
            <Button disabled={busy || query.isFetching} variant="outline" onClick={() => decide(row, false)}>Tolak</Button>
          </div>
        </article>)}
      </>}
    {message && <p role="status">{message}</p>}
  </section>;
}

function Manage({ client, owner, store, active, configured }) {
  const contacts = invitationContacts(client);
  const [selected, setSelected] = useState(contacts.length > 1 && !client.email?.trim() ? '' : '0');
  const contact = contacts[selected];
  const [issued, setIssued] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ['vault-invite',owner,store,client.id],
    queryFn: () => invitation(supabase,client.id,'status'), retry: false, gcTime: 0,
  });
  async function change(action) {
    setBusy(true);
    setNotice('');
    setIssued(null);
    try {
      const result = await invitation(supabase, client.id, action, contact?.value, contact?.channel);
      if (action === 'issue' && result.state === 'pending') {
        setIssued({ url: inviteUrl(store, result), expires: result.expires_at });
      }
      if (action === 'revoke') setNotice('Jemputan dibatalkan.');
    } catch {
      setNotice('Gagal mengemas kini jemputan. Semak status kedai dan pastikan nombor telefon atau e-mel hanya digunakan oleh seorang pelanggan.');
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
      {contacts.length > 0 ? <label className="block space-y-1">
        <span>Jemput melalui</span>
        <select className={input} disabled={busy} value={selected} onChange={event => {
          setSelected(event.target.value);
          setIssued(null);
          setNotice('');
        }}>
          {selected === '' && <option value="">Pilih nombor telefon</option>}
          {contacts.map(({ channel, value }, i) => <option key={channel + value} value={i}>
            {channel === 'phone' ? 'Telefon' : 'E-mel'} · {value}
          </option>)}
        </select>
      </label> : <p>Tambah nombor telefon yang sah atau e-mel dalam rekod pelanggan dahulu.</p>}
      {contact?.channel === 'phone' && <p className="rounded-xl bg-muted p-3">
        Ujian tempatan sahaja. Pembeli perlu mendapatkan kelulusan anda selepas mengesahkan e-mel atau akaun Google.
        Menjana pautan tidak memberikan akses kepada pesanan.
      </p>}
      {query.data?.scoped && <p role="status" className="rounded-xl bg-muted p-3">
        Kedai ini menggunakan domain sendiri atau alamat platform. Jemputan melalui pelayan tempatan ditutup untuk kedai ini.
      </p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !active || !configured || query.data?.scoped || !contact || query.isFetching}
          onClick={() => {
            if (state !== 'pending' || window.confirm('Jana semula pautan dan batalkan jemputan lama?')) change('issue');
          }}>{state === 'pending' ? 'Jana semula pautan' : 'Jana pautan jemputan'}</Button>
        {state === 'pending' && <Button variant="outline" disabled={busy} onClick={() => change('revoke')}>Batalkan jemputan</Button>}
      </div>
      {configured && active && !query.data?.scoped && state === 'pending' && issued && issued.expires === expires_at && channel === contact?.channel && <div className="space-y-2">
        <p>Pautan tempatan sekali guna. Salin sebelum meninggalkan tab. Jangan hantar kepada pelanggan sebenar.</p>
        <input className={input} aria-label="Pautan jemputan" readOnly value={issued.url} onFocus={e => e.target.select()} />
        <Button variant="outline" onClick={async () => {
          try { await navigator.clipboard.writeText(issued.url); setNotice('Pautan disalin.'); }
          catch { setNotice('Pilih dan salin pautan secara manual.'); }
        }}>Salin pautan</Button>
        {channel === 'phone' && <WhatsAppPreview phone={contact.value} expires={expires_at} verify={query.refetch} />}
      </div>}
    </>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}

export default function Invitations({ owner, store, active }) {
  const [term, setTerm] = useState('');
  const [search, setSearch] = useState('');
  const [client, setClient] = useState(null);
  const keyword = term.trim();

  useEffect(() => {
    if (!keyword || client || keyword === search) return;
    const timer = setTimeout(() => setSearch(keyword), 200);
    return () => clearTimeout(timer);
  }, [keyword, client, search]);

  const local = import.meta.env.DEV && window.location.origin === 'http://127.0.0.1:3002' &&
    import.meta.env.VITE_SUPABASE_URL === 'https://wjmuqyzwccaaydpkipnb.supabase.co';
  const configured = local && store && store === import.meta.env.VITE_VAULT_BUYER_STORE;
  const requests = useQuery({
    queryKey: ['vault-link-requests', owner, store],
    queryFn: () => linkRequests(), enabled: !!configured, retry: false, gcTime: 0,
    refetchInterval: 60000,
  });
  const waiting = requests.data?.some(row => row.client_id === client?.id);
  const query = useQuery({
    queryKey: ['vault-invite-clients', owner, search],
    queryFn: ({ signal }) => findClients(supabase, owner, search, signal),
    enabled: !!search, retry: false, gcTime: 0,
  });
  return <section className="max-w-3xl space-y-4 rounded-2xl border bg-card p-5">
    <h2 className="text-xl font-bold">Jemput Pelanggan</h2>
    <p className="text-sm">Pilih pelanggan yang mempunyai nombor telefon atau e-mel. Jemputan luput selepas 30 hari. Rekod pelanggan dan invois kekal.</p>
    {configured && <LinkRequests query={requests} active={active}
      onDecision={id => { if (client?.id === id) setClient(null); }} />}
    {!configured && <p className="rounded-xl bg-muted p-3 text-sm">
      Sambungan akaun pembeli belum diaktifkan untuk kedai ini. Pautan sebenar belum boleh dijana.
      {local && <a className="ml-1 font-medium text-primary underline" target="_blank" rel="noreferrer noopener"
        href="http://127.0.0.1:3103/login">Cuba jemputan rekaan di makmal pembeli</a>}
    </p>}
    {!active && <p className="text-sm">Buka kedai untuk menjana jemputan. Anda masih boleh menyemak atau membatalkan jemputan.</p>}
    <form className="flex gap-2" onSubmit={event => {
      event.preventDefault();
      if (!keyword) return;
      setClient(null);
      if (search !== keyword) setSearch(keyword);
      else if (!query.isFetching) query.refetch();
    }}>
      <input value={term} className={input + ' min-w-0'} aria-label="Nama pelanggan" placeholder="Cari nama pelanggan"
        autoComplete="off" maxLength={80} onChange={event => {
          setTerm(event.target.value);
          setClient(null);
          setSearch('');
        }} />
      <Button type="submit" disabled={!keyword}>Cari</Button>
    </form>
    {search && !client && <div className="space-y-2 text-sm">
      {query.isError ? <p role="alert">Carian gagal. Tekan Cari untuk mencuba semula.</p> :
        query.isFetching ? <p role="status">Mencari…</p> :
        query.data?.length ? <>
          <ul className="max-h-72 space-y-2 overflow-y-auto" aria-label="Cadangan pelanggan">
            {query.data.map(c => <li key={c.id}>
              <button type="button" className="block w-full break-words rounded-xl border p-3 text-left hover:bg-muted focus-visible:bg-muted"
                onClick={() => { setClient(c); setSearch(''); }}>{c.name} · {invitationContacts(c)[0]?.value || 'Tiada maklumat hubungan yang sah'}</button>
            </li>)}
          </ul>
          {query.data.length === 20 && <p>20 padanan pertama. Perincikan nama jika perlu.</p>}
        </> : <p role="status">Tiada padanan.</p>}
    </div>}
    {client && <>
      <p className="break-words">{client.name}</p>
      {waiting ? <p role="status">Semak permintaan pemautan pelanggan ini di atas.</p> :
        <Manage key={owner + ':' + store + ':' + client.id} client={client} owner={owner} store={store} active={active} configured={configured} />}
    </>}
  </section>;
}
