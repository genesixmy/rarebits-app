import React from 'react';
import { ArrowDown, ArrowUp, X, Package } from 'lucide-react';
import { source } from './Gallery';
import { policyLabels } from './website';

export function Featured({ draft, choices, products, update }) {
  const change = featured => update('featured', featured);
  function move(index, delta) {
    const next = [...draft.featured];
    next.splice(index + delta, 0, next.splice(index, 1)[0]);
    change(next);
  }
  const remaining = products.filter(p => !draft.featured.includes(p.key));
  return <div className="space-y-3">
    <h3 className="font-semibold">Produk Pilihan · {choices.length}/3</h3>
    <p className="text-sm text-muted-foreground">Setiap kumpulan variasi dikira sekali. Gambar diambil daripada produk yang diluluskan.</p>
    {choices.map((product, i) => <div key={draft.featured[i]} className="flex items-center gap-1 rounded-xl border pl-3 text-sm">
      <span className="min-w-0 flex-1 break-words py-2">{i + 1}. {product?.name ?? 'Tidak lagi diluluskan'}</span>
      {[[ArrowUp, 'Naik', -1], [ArrowDown, 'Turun', 1], [X, 'Buang', 0]].map(([Icon, label, delta]) =>
        <button key={label} type="button" aria-label={label + ' produk ' + (i + 1)}
          className="rounded-lg p-2.5 hover:bg-muted disabled:opacity-30"
          disabled={i + delta < 0 || i + delta >= choices.length}
          onClick={() => delta ? move(i, delta) : change(draft.featured.filter((_, n) => n !== i))}>
          <Icon size={16} />
        </button>)}
    </div>)}
    {!products.length ? <p className="text-sm">Luluskan produk di tab Senarai Produk dahulu.</p>
      : choices.length < 3 && !!remaining.length && <select aria-label="Tambah produk pilihan"
        className="h-11 w-full min-w-0 rounded-xl border bg-background px-2 text-sm" value=""
        onChange={e => change([...draft.featured, e.target.value])}>
        <option value="" disabled>Pilih produk untuk sepanduk</option>
        {remaining.map(p => <option key={p.key} value={p.key}>{p.name}{p.variants > 1 ? ' · ' + p.variants + ' variasi' : ''}</option>)}
      </select>}
  </div>;
}

export function WebsitePreview({ draft, view }) {
  const featured = view.featured.filter(Boolean);
  return <section aria-label="Pratonton draf" className="min-w-0 overflow-hidden break-words rounded-2xl border bg-card shadow-sm">
    <div className="flex items-center justify-between gap-3 p-4">
      <strong>Pratonton ringkas</strong><span className="rounded-full bg-muted px-3 py-1 text-xs">Draf peribadi</span>
    </div>
    <div className="space-y-4 bg-zinc-950 p-5 text-white">
      <div className="flex items-center gap-3">
        {view.logo && <img className="h-12 w-12 rounded-lg bg-white object-contain" src={view.logo} alt="Logo kedai" />}
        <div className="min-w-0"><p className="font-black uppercase tracking-wider">{view.name || 'Nama kedai'}</p>
          <p className="text-xs text-zinc-300">{draft.tagline}</p></div>
      </div>
      <h3 className="whitespace-pre-line text-3xl font-black uppercase leading-tight text-amber-300">{draft.headline || 'Koleksi pilihan'}</h3>
      {draft.description && <p className="whitespace-pre-wrap text-sm">{draft.description}</p>}
      <span className="inline-block max-w-full rounded-lg bg-amber-300 px-3 py-2 text-sm font-bold text-black">{draft.button.trim() || 'Terokai koleksi'} →</span>
      {!!featured.length && <div className="grid grid-cols-3 gap-2">
        {featured.map(p => <div key={p.key} className="min-w-0">
          <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-zinc-800">
            {p.photo ? <img className="h-full w-full object-cover" src={source(p.photo)} alt="" /> : <Package />}
          </div>
          <p className="mt-1 text-xs">{p.name}</p>
        </div>)}
      </div>}
    </div>
    {!!(draft.faq.length || view.contacts.length || Object.keys(policyLabels).some(k => draft[k])) &&
      <div className="divide-y px-4 text-sm">
        {draft.faq.map(({ question, answer }, i) => <details className="py-2" key={i}>
          <summary className="cursor-pointer font-medium">{question || 'Soalan ' + (i + 1)}</summary>
          <p className="whitespace-pre-wrap py-2">{answer}</p>
        </details>)}
        {Object.entries(policyLabels).map(([key, label]) => draft[key] && <details className="py-2" key={key}>
          <summary className="cursor-pointer font-medium">{label}</summary>
          <p className="whitespace-pre-wrap py-2">{draft[key]}</p>
        </details>)}
        {!!view.contacts.length && <div className="space-y-1 whitespace-pre-line py-3">
          {view.contacts.map((value, i) => <p key={i}>{value}</p>)}
        </div>}
      </div>}
  </section>;
}
