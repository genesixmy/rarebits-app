import React, { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/customSupabaseClient';
import DraftPreview from './DraftPreview';
import WebsitePublication from './WebsitePublication';
import { Featured, WebsitePreview } from './WebsitePreview';
import { contactLabels, policyLabels, preview, readBusiness, shippingLines, website } from './website';

const card = 'min-w-0 space-y-4 rounded-2xl border bg-card p-4 shadow-sm sm:p-5';
const hint = 'text-sm text-muted-foreground';

function Field({ label, value, change, maxLength, rows, ...props }) {
  const id = useId();
  const Input = rows ? 'textarea' : 'input';
  return <div className="space-y-1 text-sm">
    <label htmlFor={id} className="block font-medium">{label}</label>
    <Input id={id} className="block w-full rounded-xl border bg-background px-3 py-2" rows={rows} maxLength={maxLength}
      value={value} onChange={e => change(e.target.value)} {...props} />
  </div>;
}

function Shortcut({ tab, children }) {
  return <a href={'/settings?tab=' + tab} target="_blank" rel="noopener noreferrer"
    className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
    {children} <ExternalLink size={14} /><span className="sr-only">Buka tab baharu</span>
  </a>;
}

function Questions({ id, faq, change }) {
  const edit = (i, field, value) => change(faq.map((item, n) => n === i ? { ...item, [field]: value } : item));
  return <section className={card}>
    <h2 id={id} tabIndex={-1} className="scroll-mt-24 font-semibold">Soalan Lazim · {faq.length}/10</h2>
    {faq.map(({ question, answer }, i) => <div className="space-y-2 border-t pt-3" key={i}>
      <Field label={'Soalan ' + (i + 1)} value={question} change={v => edit(i, 'question', v)} maxLength={160} required />
      <Field label={'Jawapan ' + (i + 1)} value={answer} change={v => edit(i, 'answer', v)} maxLength={800} rows={3} required />
      <Button type="button" variant="outline" onClick={() => change(faq.filter((_, n) => n !== i))}>Buang soalan {i + 1}</Button>
    </div>)}
    {faq.length < 10 && <Button variant="outline" type="button"
      onClick={() => change([...faq, { question: '', answer: '' }])}>Tambah soalan</Button>}
  </section>;
}

export default function WebsiteEditor({ owner, visible, active }) {
  const sectionId = useId();
  const cache = useQueryClient();
  const key = ['vault-website', owner];
  const [edits, setEdits] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: key, queryFn: () => website(supabase, owner), enabled: visible, staleTime: 0, retry: false, gcTime: 0,
  });
  const profile = useQuery({
    queryKey: ['vault-business', owner], queryFn: () => readBusiness(supabase, owner), enabled: visible, staleTime: 0, retry: false, gcTime: 0,
  });
  const dirty = !!edits;
  useEffect(() => {
    if (!dirty) return;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const retry = () => { query.refetch(); profile.refetch(); };
  if (!query.data || !profile.data) {
    return query.isError || profile.isError
      ? <p role="alert">Draf atau profil gagal dimuatkan. <Button onClick={retry}>Cuba lagi</Button></p>
      : <p role="status">Memuatkan draf laman kedai…</p>;
  }

  const { products } = query.data;
  const { draft, revision } = edits ?? query.data;
  const business = profile.data;
  const view = preview(draft, business, products);
  const rates = shippingLines(business.shipping_policy);
  const stale = revision !== query.data.revision;
  const invalid = stale ? 'Draf telah berubah di tab lain. Salin suntingan anda sebelum memuat semula.'
    : view.featured.some(p => !p) ? 'Buang produk yang tidak lagi diluluskan sebelum menyimpan.'
    : draft.faq.some(q => !q.question.trim() || !q.answer.trim()) ? 'Lengkapkan soalan dan jawapan sebelum menyimpan.'
    : '';

  function update(field, value) {
    setNotice('');
    setEdits({ revision, draft: { ...draft, [field]: value } });
  }
  const bind = field => ({ value: draft[field], change: v => update(field, v) });
  const toggle = (field, label, value) => <label key={field} className="flex items-start gap-2 break-words text-sm">
    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={draft[field]}
      onChange={e => update(field, e.target.checked)} />
    <span className="min-w-0">{label} · {value || 'Belum ditetapkan'}</span>
  </label>;

  async function save(event) {
    event.preventDefault();
    if (!edits || invalid || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const saved = await website(supabase, owner, edits);
      await cache.cancelQueries({ queryKey: key });
      cache.setQueryData(key, saved);
      setEdits(null);
      setNotice('Draf disimpan. Paparan pelanggan belum berubah.');
    } catch (error) {
      setNotice(error.message === 'VAULT_STALE' ? 'Draf telah berubah. Semak versi terkini.'
        : 'Draf gagal disimpan. Semak sambungan dan pilihan produk.');
      query.refetch();
    } finally {
      setBusy(false);
    }
  }

  function goToSection(event) {
    const select = event.currentTarget;
    const target = document.getElementById(sectionId + select.value);
    select.value = '';
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }

  return <form onSubmit={save} className="space-y-4">
    <p className={hint}>Hanya anda boleh melihat draf ini sehingga anda menerbitkannya di kedai ujian.</p>
    <div id={sectionId + 'actions'} tabIndex={-1} className="scroll-mt-24">
      <DraftPreview owner={owner} business={business} draft={draft} products={products} view={view}
        disabled={busy || query.isError || profile.isError || view.featured.some(p => !p)} />
    </div>
    <WebsitePublication owner={owner} active={active} visible={visible} view={view} draft={draft}
      business={business} revision={revision} blocked={dirty || busy || !!invalid || query.isError || profile.isError}
      retry={retry} />
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <section className={card}>
          <h2 id={sectionId + 'profile'} tabIndex={-1} className="scroll-mt-24 font-semibold">Profil Kedai</h2>
          <p className={hint + ' break-words'}>Profil perniagaan · {business.company_name || 'Belum ditetapkan'}</p>
          <Field label="Nama kedai" placeholder={business.company_name || 'Ikut nama perniagaan'} {...bind('name')} maxLength={80} />
          <p className={hint}>Kosongkan untuk ikut nama dalam profil perniagaan.</p>
          <Field label="Slogan" {...bind('tagline')} maxLength={100} />
          {toggle('logo', 'Gunakan logo perniagaan', business.logo_url && 'Tersedia')}
          <h3 className="border-t pt-3 text-sm font-semibold">Maklumat untuk dipaparkan</h3>
          <p className={hint}>Pilih hanya maklumat yang sesuai dikongsi dengan pembeli. Nilai mengikut profil terkini.</p>
          {Object.entries(contactLabels).map(([key, label]) => toggle(key, label, business[key]))}
          <Shortcut tab="business">Edit profil perniagaan</Shortcut>
        </section>
        <section className={card}>
          <h2 id={sectionId + 'banner'} tabIndex={-1} className="scroll-mt-24 font-semibold">Sepanduk Utama</h2>
          <Field label="Tajuk" {...bind('headline')} placeholder="Koleksi pilihan" rows={2} maxLength={100} />
          <Field label="Penerangan ringkas" {...bind('description')} rows={3} maxLength={360} />
          <Field label="Teks butang ke senarai produk" {...bind('button')} placeholder="Terokai koleksi" maxLength={36} />
          <Featured draft={draft} choices={view.featured} products={products} update={update} />
        </section>
        <Questions id={sectionId + 'faq'} faq={draft.faq} change={value => update('faq', value)} />
        <section className={card}>
          <h2 id={sectionId + 'policy'} tabIndex={-1} className="scroll-mt-24 font-semibold">Polisi Kedai</h2>
          <p className={hint}>Kadar dan promosi diurus di Tetapan Penghantaran. Isi penerangan tambahan sahaja.</p>
          {Object.entries(policyLabels).map(([key, label]) =>
            <Field key={key} label={label} {...bind(key)} rows={4} maxLength={1600} />)}
        </section>
      </fieldset>
      <aside className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto">
        <div id={sectionId + 'preview'} tabIndex={-1} className="scroll-mt-24">
          <WebsitePreview draft={draft} view={view} />
        </div>
        <section className={card}>
          <h2 id={sectionId + 'shipping'} tabIndex={-1} className="scroll-mt-24 font-semibold">Kaedah Penghantaran</h2>
          {rates.length ? <ul className="space-y-2 text-sm">{rates.map(line => <li key={line}>{line}</li>)}</ul>
            : <p className={hint}>Tiada kaedah penghantaran aktif.</p>}
          <Shortcut tab="shipping">Urus penghantaran</Shortcut>
        </section>
      </aside>
    </div>
    <div className="sticky bottom-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 text-sm shadow-lg">
      <select aria-label="Pergi ke bahagian laman kedai" defaultValue="" onChange={goToSection}
        className="h-10 min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm sm:max-w-48">
        <option value="" disabled>Pergi ke bahagian</option>
        <option value="profile">Profil kedai</option>
        <option value="banner">Sepanduk dan produk</option>
        <option value="faq">Soalan lazim</option>
        <option value="policy">Polisi kedai</option>
        <option value="shipping">Penghantaran</option>
        <option value="preview">Pratonton ringkas</option>
        <option value="actions">Pratonton dan penerbitan</option>
      </select>
      <span className="order-first w-full text-muted-foreground sm:order-none sm:mr-auto sm:w-auto" role="status">{invalid || notice || (edits ? 'Belum disimpan' : revision ? 'Draf disimpan' : 'Draf baharu')}</span>
      {(query.isError || profile.isError) && <Button type="button" variant="outline" onClick={retry}>Cuba muat semula</Button>}
      {!!edits && <Button type="button" variant="outline" className="order-last w-full sm:order-none sm:w-auto" disabled={busy} onClick={() => {
        if (!window.confirm('Buang suntingan yang belum disimpan dan muat semula draf?')) return;
        setEdits(null); setNotice(''); retry();
      }}>Buang suntingan</Button>}
      <Button type="submit" disabled={busy || !edits || !!invalid}><Save size={16} className="mr-2" />{busy ? 'Menyimpan…' : 'Simpan draf'}</Button>
    </div>
  </form>;
}
