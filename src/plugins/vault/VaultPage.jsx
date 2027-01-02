import Domains from './Domains.jsx';
import Orders from './Orders.jsx';
import Invitations from './Invitations.jsx';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Store, Search, RefreshCw, Check, Pause, Play, Eye } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { CatalogView } from '@/components/ui/catalog-view';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { useSearchParams } from 'react-router-dom';
import WebsiteEditor from './WebsiteEditor';
import Gallery from './Gallery';
import { BulkPrice, OfferGroup, Thumbnail } from './CatalogControls';
import { fetchVariantIndex } from '@/lib/inventoryGroups';
import { groupOffers, offerPage, selectRows, vaultRows } from '@/lib/vaultInventory';
import { prepare, priceInput, sen, stockLabels } from './offers';

const states = { new: 'Belum Dicipta', draft: 'Draf', active: 'Aktif', paused: 'Ditutup Sementara' };
const stages = { ready: 'Diluluskan', hidden: 'Tersembunyi', review: 'Perlu Semakan' };
const actions = {
  create: ['Cipta Kedai', 'Kedai baharu akan disimpan sebagai draf. Anda boleh memilih produk sebelum membuka kedai.'],
  activate: ['Buka Kedai', 'Pelanggan akan dapat melihat semua produk dan variasi yang telah diluluskan.'],
  pause: ['Tutup Sementara', 'Pelanggan tidak dapat melihat produk sehingga anda membuka semula kedai. Semua produk dan tetapan akan disimpan.'],
  unpublish: ['Sembunyikan Produk', 'Pelanggan tidak akan melihat produk yang dipilih. Stok dan harga dalam Inventori kekal.'],
  publish: ['Terbitkan Produk', 'Semak nama, penerangan dan butiran variasi. Pastikan tiada maklumat peribadi dipaparkan.'],
};
const money = amount => amount ? 'RM ' + priceInput(amount) : 'Tiada harga';
const variant = row => Object.entries(row.content.attributes).map(([k,v]) => k + ' · ' + v).join('  /  ');
const input = 'h-10 rounded-xl border bg-background px-3 text-sm';

function Confirmation({ dialog, busy, close, save }) {
  const { action, rows, version, state } = dialog;
  const [prices, setPrices] = useState(rows.map(row => priceInput(row.override_sen)));
  const [include, setInclude] = useState(rows.map(r => !!r.content.include_media));
  const [received, setReceived] = useState({});
  const offers = rows.map((row, i) => {
    if (action !== 'publish') return { item_id: row.item_id };
    const offer = prepare(row, prices[i]);
    if (!offer) return null;
    const { gallery, media_hash } = row.content;
    if (include[i] && (!media_hash || ![...gallery.group, ...gallery.variant].every(p => received[p.id]))) return null;
    return { ...offer, media_approval: include[i] ? media_hash : null };
  });
  return (
    <AlertDialog open onOpenChange={open => { if (!open && !busy) close(); }}>
      <AlertDialogContent className="max-h-[90dvh] w-[94vw] max-w-xl grid-rows-[auto_minmax(0,1fr)_auto] gap-4 rounded-2xl p-5">
        <header>
          <AlertDialogTitle>{action === 'publish' ? 'Pratonton Produk' : actions[action][0]}</AlertDialogTitle>
          <AlertDialogDescription className="mt-2">
            {actions[action][1]} {action === 'publish' && (state === 'active'
              ? 'Kedai aktif. Perubahan berkuat kuasa serta-merta.'
              : 'Produk akan ditandakan sebagai Diluluskan. Pelanggan hanya dapat melihatnya selepas kedai dibuka.')}
          </AlertDialogDescription>
        </header>
        <div className="min-h-0 space-y-3 overflow-y-auto">
          {action === 'publish' && rows.length > 1 && <BulkPrice count={rows.length} setPrices={setPrices} busy={busy} />}
          {rows.map((row, i) => (
            <article key={row.item_id} className="space-y-2 break-words rounded-xl border p-4 text-sm">
              <p className="text-xs text-muted-foreground">SKU dalaman · {row.sku || 'Tiada SKU'}</p>
              <h3 className="font-semibold">{row.content.name}</h3>
              {variant(row) && <p>{variant(row)}</p>}
              {action === 'publish' && <>
                <Gallery row={row} checked={include[i]} busy={busy}
                  report={(id, ok) => setReceived(prev => ({ ...prev, [id]: ok }))}
                  change={value => setInclude(prev => prev.map((v, j) => j === i ? value : v))} />
                <p className="whitespace-pre-wrap text-muted-foreground">{row.content.description}</p>
                <div className="flex flex-wrap justify-between gap-2 font-semibold text-teal-700 dark:text-teal-300">
                  <span>{stockLabels[row.availability]} · {row.available} unit tersedia</span>
                  <span>{money(sen(prices[i].trim() || row.base_price))}</span>
                </div>
                <label className="block border-t pt-3">Harga Online (RM)
                  <input className={input + ' mt-1 w-full'} inputMode="decimal" disabled={busy}
                    placeholder="Ikut harga inventori" value={prices[i]}
                    onChange={e => setPrices(prices.map((p,j) => i === j ? e.target.value : p))} />
                </label>
                <p className="text-xs text-muted-foreground">Kosongkan untuk ikut harga inventori ({money(sen(row.base_price))}).</p>
                {!prepare(row, prices[i]) && <p role="alert" className="text-destructive">{!row.sku ? 'Jana SKU di Inventori dahulu.' : 'Semak nama dan harga. Masukkan harga positif dengan maksimum dua tempat perpuluhan.'}</p>}
              </>}
            </article>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <AlertDialogCancel disabled={busy} className="mt-0">Batal</AlertDialogCancel>
          <Button disabled={busy || offers.some(o => !o)} onClick={() => save(action, version, offers)}>
            {busy ? 'Menyimpan…' : actions[action][0]}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function VaultPage({ owner }) {
  const [params, setParams] = useSearchParams();
  const website = params.get('tab') === 'website';
  const invitations = params.get('tab') === 'invitations';
  const orders = params.get('tab') === 'orders';
  const domains = params.get('tab') === 'domains';
  const catalog = !domains && !website && !invitations && !orders;
  const [visited, setVisited] = useState(website);
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState('all');
  const [view, setView] = useState(null);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['vault', owner, search, filter],
    queryFn: async () => {
      const result = await vaultRows(supabase, owner, filter, search);
      const links = result.state !== 'new' ? await fetchVariantIndex(supabase, owner) : new Map();
      const groups = groupOffers(result.items, links).filter(bucket => bucket.group);
      return { ...result, groups, hasGroups: links.size > 0 };
    },
    retry: false,
    gcTime: 0,
    refetchInterval: dialog ? false : 30000,
    refetchOnWindowFocus: !dialog,
  });

  function navigate(next, index = 0) {
    setSelected([]);
    setFilter(next);
    setPage(index);
    setNotice('');
  }

  async function save(action, version, offers) {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('vault_manage_v1', {
        p_owner: owner, p_action: action, p_version: version ?? null, p_items: offers,
      });
      if (error) throw error;
      const saved = new Set(offers.map(offer => offer.item_id));
      setSelected(prev => prev.filter(id => !saved.has(id)));
      setNotice(selected.length > offers.length && offers.length
        ? 'Perubahan disimpan. Semak baki pilihan untuk pengesahan berikutnya.'
        : 'Perubahan disimpan.');
    } catch (e) {
      setNotice(e.message?.includes('VAULT_STALE') ? 'Rekod telah berubah. Semak pratonton baharu.'
        : 'Simpanan tidak dapat disahkan. Semak status terkini sebelum mencuba lagi.');
      setSelected([]);
    } finally {
      setDialog(null);
      await refetch();
      setBusy(false);
    }
  }

  // Keep the editor and its unsaved draft mounted across catalogue query keys.
  const showEditor = website && !!data;
  const editor = (visited || website) && data?.state !== 'new' && (
    <div key={owner} hidden={!showEditor}>
      <WebsiteEditor owner={owner} active={data?.state === 'active'} visible={showEditor} />
    </div>
  );
  if (!data) return <div className="mx-auto max-w-6xl space-y-5">
    {isError
      ? <div role="alert">Senarai produk gagal dimuatkan. <Button variant="outline" onClick={() => refetch()}>Cuba lagi</Button></div>
      : <p role="status">Memuatkan senarai produk…</p>}
    {editor}
  </div>;
  const { state, ready, total, review } = data;
  const grouped = view ?? data.hasGroups;
  const { current, pages, visible, items, matches } = offerPage(data, grouped, page);
  const toggle = (rows, checked) => setSelected(prev => selectRows(prev, rows, checked));
  const active = state === 'active';
  const storeAction = state === 'new' ? 'create' : active ? 'pause' : 'activate';
  const chosen = items.filter(row => selected.includes(row.item_id));
  const ask = (action, rows = []) => setDialog({ action, rows: rows.slice(0, 40), state, version: data.version });
  const counts = { all: total, ready, review, hidden: total - ready - review };
  const labels = { all: 'Semua Produk', ...stages, ready: active ? 'Diterbitkan' : 'Diluluskan' };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <section className="rounded-2xl border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="rounded-2xl bg-primary/10 p-3 text-primary"><Store /></span>
            <div><h1 className="text-2xl font-bold">Pengurusan Kedai</h1>
              <p className="text-sm text-muted-foreground">Status kedai · <strong className={active ? 'text-emerald-600' : ''}>{states[state]}</strong></p>
            </div>
          </div>
          <Button disabled={busy} variant={active ? 'outline' : 'default'} onClick={() => ask(storeAction)}>
            {active ? <Pause size={16} /> : <Play size={16} />}<span className="ml-2">{actions[storeAction][0]}</span>
          </Button>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">{state === 'new'
          ? 'Cipta kedai untuk memilih produk dan variasi daripada Inventori RareBits.'
          : active ? 'Kedai anda sedang dibuka. Pelanggan boleh melihat produk yang telah diterbitkan.'
          : state === 'paused' ? 'Kedai anda ditutup sementara. Semua produk dan tetapan kedai masih disimpan.'
          : 'Kedai anda masih dalam persediaan. Lengkapkan profil kedai dan pilih produk sebelum membuka kedai.'}</p>
        {data.public_id && <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">Tetapan Teknikal</summary>
          <p className="mt-2 break-all">ID awam kedai · <code>{data.public_id}</code></p>
          <p className="mt-1 text-muted-foreground">Menyahaktifkan plugin hanya menyembunyikan menu pengurusan. Untuk menutup kedai, pilih Tutup Sementara.</p>
        </details>}
      </section>
      {notice && <p role="status" className="rounded-xl border bg-muted p-3 text-sm">{notice}</p>}
      {state !== 'new' && <>
        <nav aria-label="Pengurusan Kedai" className="flex flex-wrap gap-2">
          <Button variant={catalog ? 'default' : 'outline'} aria-pressed={catalog}
            onClick={() => setParams({})}>Senarai Produk</Button>
          <Button variant={website ? 'default' : 'outline'} aria-pressed={website}
            onClick={() => { setVisited(true); setParams({ tab: 'website' }); }}>Laman Kedai</Button>
          <Button variant={domains ? 'default' : 'outline'} aria-pressed={domains}
            onClick={() => setParams({ tab: 'domains' })}>Domain</Button>
          <Button variant={invitations ? 'default' : 'outline'} aria-pressed={invitations}
            onClick={() => setParams({ tab: 'invitations' })}>Jemputan Pelanggan</Button>
          <Button variant={orders ? 'default' : 'outline'} aria-pressed={orders}
            onClick={() => setParams({ tab: 'orders' })}>Pesanan</Button>
        </nav>
        {domains && <Domains key={owner} owner={owner} active={active} client={supabase} />}
        {orders && <Orders key={owner} />}
        {invitations && <Invitations owner={owner} active={active} store={data.public_id} />}
      </>}
      {editor}
      {state !== 'new' && catalog && <>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Object.entries(counts).map(([key,value]) => <button key={key} aria-pressed={filter === key}
            className={'rounded-xl border p-3 text-left ' + (filter === key ? 'border-primary bg-primary/10' : 'bg-card')}
            onClick={() => navigate(key)}>
            <span className="block text-sm">{labels[key]}</span>
            <strong className="text-xl tabular-nums">{value}</strong>
          </button>)}
        </div>
        <form className="flex gap-2" onSubmit={event => { event.preventDefault(); setSearch(term.trim()); navigate(filter); }}>
          <input className={input + ' min-w-0 flex-1'} aria-label="Cari produk" type="search" maxLength={100}
            placeholder="Nama, SKU atau variasi" value={term} onChange={e => { setTerm(e.target.value); if (!e.target.value) { setSearch(''); navigate(filter); } }} />
          <Button type="submit" aria-label="Cari"><Search size={18} /></Button>
          <Button type="button" variant="outline" aria-label="Muat semula" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw size={16} className={isFetching ? 'animate-spin' : ''} />
          </Button>
        </form>
        <CatalogView grouped={grouped} onChange={value => { setView(value); navigate(filter); }} />
        <section className="divide-y rounded-2xl border bg-card">
          {items.length ? <div className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
            <label className="flex cursor-pointer items-center gap-3"><input type="checkbox" className="h-4 w-4" checked={chosen.length === items.length}
              onChange={e => setSelected(e.target.checked ? items.map(r => r.item_id) : [])} /> Pilih semua di halaman ini</label>
            <span className="text-muted-foreground">{grouped && data.groups.length + ' kumpulan · '}{matches} item</span>
          </div> : <p className="p-8 text-center text-sm text-muted-foreground">{grouped ? 'Tiada kumpulan sepadan. Semak tab Setiap item.' : 'Tiada item untuk paparan ini.'}</p>}
          {visible.map(bucket => <OfferGroup key={bucket.key} bucket={bucket} selected={selected}
            toggle={toggle} filtered={!!search || filter !== 'all'}>
          {bucket.rows.map(row => (
            <label key={row.item_id} className={'flex cursor-pointer items-start gap-3 p-4 hover:bg-muted/50 ' + (selected.includes(row.item_id) ? 'bg-primary/5' : '')}>
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={selected.includes(row.item_id)}
                onChange={e => setSelected(e.target.checked ? [...selected,row.item_id] : selected.filter(id => id !== row.item_id))} />
              <div className="grid min-w-0 flex-1 grid-cols-2 items-center gap-3 text-sm md:grid-cols-[2fr_1fr_1fr]">
                <div className="col-span-2 min-w-0 break-words md:col-span-1">
                  <div className="flex items-center gap-3">
                    <Thumbnail row={row} />
                    <div className="min-w-0">
                      <strong>{row.item_name}</strong>
                      {variant(row) && <p>{variant(row)}</p>}
                      <p className="text-xs text-muted-foreground">{row.sku || 'Tiada SKU'}</p>
                    </div>
                  </div>
                </div>
                <div><p className="font-semibold tabular-nums">{money(row.override_sen ?? sen(row.base_price))}</p>
                  <p className="text-xs text-muted-foreground">{row.override_sen ? 'Harga Online' : 'Harga Inventori'}</p>
                </div>
                <div className="text-right">
                  <span className={'inline-block rounded-full px-2 py-1 text-xs font-medium ' + (row.stage === 'ready' ? 'bg-emerald-100 text-emerald-900' : row.stage === 'review' ? 'bg-amber-100 text-amber-900' : 'bg-muted text-muted-foreground')}>{labels[row.stage]}</span>
                  <p className="mt-1 text-xs">{stockLabels[row.availability]} · {row.available} unit tersedia</p>
                </div>
              </div>
            </label>
          ))}
          </OfferGroup>)}
        </section>
        {pages > 1 && <div className="flex items-center justify-between">
          <Button variant="outline" disabled={!current} onClick={() => navigate(filter,current-1)}>Kembali</Button>
          <span>{current+1} / {pages}</span>
          <Button variant="outline" disabled={current + 1 >= pages} onClick={() => navigate(filter,current+1)}>Seterusnya</Button>
        </div>}
        {!!chosen.length && <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 shadow-lg">
          <span className="mr-auto flex items-center gap-1 text-sm"><Check size={16} />{chosen.length} dipilih{chosen.length > 40 && ' · 40 pertama dahulu'}</span>
          {chosen.every(row => row.stage !== 'hidden') && <Button variant="outline" disabled={busy} onClick={() => ask('unpublish',chosen)}>Sembunyikan Produk</Button>}
          <Button disabled={busy} onClick={() => ask('publish',chosen)}><Eye className="mr-2 h-4 w-4" />Pratonton</Button>
        </div>}
      </>}
      {dialog && <Confirmation dialog={dialog} busy={busy} close={() => setDialog(null)} save={save} />}
    </div>
  );
}
