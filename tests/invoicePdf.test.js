import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PageSizes, decodePDFRawStream } from 'pdf-lib';
import { customerTotals, renderInvoicePdf } from '../src/lib/invoices/a4Pdf.js';

const invoice = {
  invoice_number: 'RB-DEMO-001', invoice_date: '2026-12-15', status: 'paid',
  subtotal: 70, channel_fee_amount: 3.50, invoice_items: [
    { item: { name: 'Produk A', category: 'Koleksi' }, quantity: 1, unit_price: 70, cost_price: 49.99 },
  ],
};
const settings = { companyName: 'Kedai Contoh', showGeneratedByA4: true };
const summary = { originalTotal: 70, finalTotal: 70, adjustmentTotal: 0, returnedTotal: 0 };

async function generate(data, overrides = {}) {
  const blob = await renderInvoicePdf({ invoice: data, summary, settings, shipping: 0, ...overrides });
  assert.equal(blob.type, 'application/pdf');
  const doc = await PDFDocument.load(await blob.arrayBuffer());
  assert.equal(doc.getTitle(), 'Invois RB-DEMO-001');
  return doc.getPages().map(page => {
    const [w, h] = PageSizes.A4;
    assert.deepEqual(page.getSize(), { width: w, height: h });
    const contents = page.node.Contents();
    const bytes = decodePDFRawStream(doc.context.lookup(contents.get(0))).decode();
    const raw = Buffer.from(bytes).toString('latin1');
    return [...raw.matchAll(/<([\da-f]+)> Tj/gi)].map(m => Buffer.from(m[1], 'hex').toString('latin1')).join('\n');
  });
}

test('A4 includes buyer fallback, seller and MYR but excludes cost and platform fees', async () => {
  const pages = await generate(invoice);
  assert.equal(pages.length, 1);
  assert.match(pages[0], /Kedai Contoh.*INVOIS KEPADA.*Pelanggan Walk-in/s);
  assert.match(pages[0], /INVOIS\nRB-DEMO-001\nDIBAYAR.*RM 70\.00.*Baki.*RM 0\.00/s);
  assert.doesNotMatch(pages[0], /49\.99|3\.50/);
});

test('customer rows distinguish discount, delivery, tax, adjustments and refunds', () => {
  const rows = customerTotals({ subtotal: 70, tax_amount: 1, discount_amount: 5 },
    { ...summary, adjustmentTotal: 4, returnedTotal: 10 }, 6);
  assert.deepEqual(rows, [['Subjumlah', 70], ['Diskaun', -5], ['Penghantaran', 6],
    ['Cukai', 1], ['Pelarasan harga', -4], ['Pulangan', -10]]);
});

test('unpaid and returned invoices use the correct status, date and net total', async () => {
  const [unpaid] = await generate({ ...invoice, status: 'finalized', due_date: '2027-01-02', client: { name: 'Nama Ujian' } });
  assert.match(unpaid, /INVOIS\nRB-DEMO-001\nBELUM DIBAYAR.*TARIKH AKHIR BAYARAN.*02 Jan 2027.*Nama Ujian/s);
  assert.doesNotMatch(unpaid, /Bayaran bersih/);
  const [returned] = await generate({ ...invoice, status: 'returned' }, {
    summary: { ...summary, returnedTotal: 70, finalTotal: 0 },
  });
  assert.match(returned, /DIPULANGKAN.*Pulangan.*-RM 70\.00.*JUMLAH\nRM 0\.00/s);
});

test('50 wrapped items retain order, repeating headers, page numbers and a single footer', async () => {
  const items = Array.from({ length: 50 }, (_, i) => ({
    is_manual: true, item_name: 'Produk-' + String(i).padStart(3, '0') + ' ' + 'ABC'.repeat(32),
    quantity: 1, unit_price: 1.4,
  }));
  const pages = await generate({ ...invoice, invoice_items: items });
  assert.ok(pages.length >= 3 && pages.length <= 8);
  const text = pages.join('\n');
  assert.deepEqual(text.match(/Produk-\d{3}/g), items.map(item => item.item_name.split(' ')[0]));
  assert.equal(text.match(/Terima kasih/g).length, 1);
  assert.match(pages.at(-1), /Produk-049.*JUMLAH.*Terima kasih/s);
  pages.forEach((s, index) => {
    assert.ok(s.includes('Halaman ' + (index + 1) + ' / ' + pages.length));
    if (s.includes('Produk-')) assert.ok(s.includes('KUANTITI'));
  });
});
