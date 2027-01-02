import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { PDFDocument, PageSizes } from 'pdf-lib';
import { readFileSync } from 'node:fs';
import { db, initializeDatabase } from './fixture.mjs';
import { handle, seed, snapshot, user } from './sales-api.mjs';

const { chromium } = createRequire(resolve('package.json'))('playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const origin = 'http://127.0.0.1:4217';
const server = await preview({ root, configFile: false, preview: { host: '127.0.0.1', port: 4217, strictPort: true } });
let browser, page;
const errors = [];
const itemName = 'Stock 2D';
const button = name => page.getByRole('button', { name, exact: true }).first();
const input = label => page.getByText(label, { exact: true }).last().locator('..').locator('input').first();
const text = () => page.locator('body').innerText();
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date());
const navigate = path => page.locator('a[href="' + path + '"]:visible').first().click();
async function visible(...parts) {
  try {
    await page.waitForFunction(expected => {
      const content = document.body.innerText.toLowerCase().replace(/\s+/g, ' ');
      return expected.every(part => content.includes(part.toLowerCase()));
    }, parts);
  } catch (error) {
    throw new Error('Expected on ' + page.url() + ': ' + parts.join(', '), { cause: error });
  }
}

async function state(step, stock, balance, status, total, postings) {
  const { wallet, items, invoices, lines, transactions } = await snapshot();
  assert.equal(items.length, 1);
  assert.equal(items[0].date_bought, today);
  assert.equal(invoices.length, status ? 1 : 0);
  assert.equal(lines.length, invoices.length);
  if (status) assert.equal(invoices[0].invoice_date, today);
  if (status) assert(invoices[0].invoice_number.startsWith('RB-INV-' + today.replaceAll('-', '') + '-'));
  for (const tx of transactions) assert.equal(tx.transaction_date, today);
  assert.deepEqual([items[0].quantity, wallet.balance, invoices[0]?.status,
    invoices[0]?.final_total, transactions.length], [stock, balance, status, total, postings], step);
  assert.deepEqual(errors, []);
  console.log('PASS', step, { stock, balance, status, total, postings });
}

async function checkOptionalClientEmail() {
  await page.goto(origin + '/clients');
  const form = page.locator('form').filter({ has:page.getByPlaceholder('cth: John Doe') });
  const add = async (name, email = '') => {
    await button('Tambah Pelanggan').click();
    await form.getByPlaceholder('cth: John Doe').fill(name);
    await form.locator('[type=email]').fill(email);
    if (name === 'No email A') {
      await form.getByPlaceholder('cth: 012-3456789').fill('0123456789');
      await form.getByPlaceholder(/Jalan ABC/).fill('Alamat rekaan');
    }
    await form.getByRole('button',{name:'Simpan'}).click();
  };
  // Some pre-hotfix installations already have a client with an empty string.
  await db.exec("INSERT INTO clients(user_id,name,email) VALUES(auth.uid(),'Legacy blank','')");
  for (const name of ['No email A','No email B']) {
    await add(name);
    await form.waitFor({state:'hidden'});
  }
  const mail = 'client@example.invalid';
  await add('With email',mail);
  await form.waitFor({state:'hidden'});
  await add('Duplicate',mail);
  await visible('E-mel ini sudah digunakan');
  assert(!((await text()).includes('uq_clients_user_email')));
  await form.getByRole('button',{name:'Batal'}).click();
  await page.getByRole('row').filter({hasText:'With email'}).getByRole('button').click();
  await page.getByRole('menuitem',{name:'Sunting'}).click();
  await form.locator('[type=email]').fill('');
  await form.getByRole('button',{name:'Kemas Kini'}).click();
  await form.waitFor({state:'hidden'});
  assert.equal((await db.query("SELECT * FROM clients WHERE email IS NULL AND name IN ('No email A','No email B','With email')")).rows.length,3);
  assert.equal((await db.query("SELECT 1 FROM clients c JOIN client_phones p ON p.client_id=c.id JOIN client_addresses a ON a.client_id=c.id WHERE c.name='No email A' AND p.phone_number='0123456789' AND a.address='Alamat rekaan'")).rows.length,1);
  await db.exec("DELETE FROM clients WHERE name IN ('Legacy blank','No email A','No email B','With email')");
  console.log('PASS optional client email, phone, address, duplicate message and clearing email');
}

async function checkPageScroll() {
  const desktop = page.viewportSize();
  // Keep both pages scrollable even with only one item in the fixture.
  const style = await page.addStyleTag({ content: 'main { min-height: 200vh; }' });
  await navigate('/');
  const dashboard = page.getByRole('heading', { name: /Selamat Kembali/ });
  const inventory = page.getByRole('heading', { name: itemName, exact: true });
  for (const mobile of [false, true]) {
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    await dashboard.waitFor();
    const halfway = await page.evaluate(() => {
      window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2);
      return window.scrollY;
    });
    assert(halfway > 0);
    if (mobile) {
      await button('Buka menu').click();
      await navigate('/inventory');
    } else {
      // A pointer click on an off-screen link would scroll it into view first.
      await page.locator('aside a[href="/inventory"]').first().evaluate(link => link.click());
    }
    await inventory.waitFor();
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'Inventory should open at the top');
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.goBack();
    await dashboard.waitFor();
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'Back should open Dashboard at the top');
  }
  await page.setViewportSize(desktop);
  await style.evaluate(node => node.remove());
  await navigate('/inventory');
  await inventory.waitFor();
  console.log('PASS desktop and mobile scroll reset on navigation and Back');
}

let failInvoiceSigning = false;
async function checkPdf(download) {
  assert.match(download.suggestedFilename(), /^invoice-.*\.pdf$/);
  const pdf = await PDFDocument.load(readFileSync(await download.path()));
  assert.equal(pdf.getPageCount(), 1);
  assert.deepEqual(pdf.getPage(0).getSize(), { width: PageSizes.A4[0], height: PageSizes.A4[1] });
  assert.match(pdf.getTitle(), /^Invois RB-INV-/);
  assert.equal(pdf.getAuthor(), 'Test & Co');
}

async function checkWhatsApp() {
  await button('Cetak').click();
  const direct = page.waitForEvent('download');
  await button('Muat turun PDF').click();
  await checkPdf(await direct);
  await button('Tutup').click();
  await button('Cetak').click();
  await button('Cetak A4').click();
  await page.locator('iframe[title="Pratonton invois A4"]').waitFor();
  const fromPreview = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Muat turun PDF' }).click();
  await checkPdf(await fromPreview);
  await button('Tutup').click();
  console.log('PASS direct A4 PDF and print preview');

  const desktop = page.viewportSize();
  const dialog = page.getByRole('alertdialog');
  const recipient = dialog.getByLabel('Nombor WhatsApp (pilihan)');
  const link = dialog.getByRole('link', { name: 'Buka WhatsApp' });
  const getLink = async () => new URL(await link.getAttribute('href'));
  // Inspect the link locally. Never open WhatsApp or send anything.
  await button('Send WhatsApp').click();
  await link.waitFor();
  assert.equal(await recipient.inputValue(), '');
  const picker = await getLink();
  assert.equal(picker.origin, 'https://wa.me');
  assert.equal(picker.pathname, '/');
  assert.match(picker.searchParams.get('text'), /Jumlah: RM50\.00/);
  assert.match(picker.searchParams.get('text'), /\/object\/sign\/wallet_receipts\/.+\/invoice-shares\//);
  assert.doesNotMatch(picker.searchParams.get('text'), /\/object\/public\/|:4217\/i\//);
  await recipient.fill('012-345 6789');
  assert.equal((await getLink()).pathname, '/60123456789');
  await recipient.fill('invalid');
  assert.equal(await link.count(), 0);
  await recipient.fill('+60 12 345 6789');
  assert.equal((await getLink()).pathname, '/60123456789');
  await button('Tutup').click();

  await page.setViewportSize({ width: 390, height: 844 });
  failInvoiceSigning = true;
  await button('Send WhatsApp').click();
  await visible('Pautan gagal dijana');
  assert.doesNotMatch((await getLink()).searchParams.get('text'), /https?:/);
  const box = await link.boundingBox();
  assert(box && box.x >= 0 && box.x + box.width <= 390);
  const download = page.waitForEvent('download');
  await button('Muat turun PDF').click();
  await checkPdf(await download);
  await button('Tutup').click();
  failInvoiceSigning = false;
  await page.setViewportSize(desktop);
  console.log('PASS WhatsApp recipient, private link, invalid number and mobile PDF fallback');
}

async function checkPaperang() {
  // Never invoke the operating system's real share sheet in automation.
  await page.evaluate(() => {
    Object.defineProperties(navigator, {
      canShare: { configurable: true, value: ({ files }) => files[0].type === 'image/png' },
      share: { configurable: true, value: async () => { throw new DOMException('Cancelled', 'AbortError'); } },
    });
  });
  await button('Cetak').click();
  const automatic = page.waitForEvent('download');
  await button('Export Paperang').click();
  const download = await automatic;
  assert.match(download.suggestedFilename(), /^invoice-.*\.png$/);
  assert.equal(await download.failure(), null);
  const png = readFileSync(await download.path());
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 384);
  assert(png.readUInt32BE(20) > 500);
  const preview = page.getByAltText('Pratonton resit Paperang');
  await preview.waitFor();
  await visible('Logo gagal dimuatkan');
  assert.equal(await page.getByText(/Kod QR gagal/).count(), 0);
  const ink = await preview.evaluate(async image => {
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let dark = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 80 && pixels[i + 3] === 255) dark++;
    return dark;
  });
  assert(ink > 1000, 'Receipt must contain visible ink');
  await button('Kongsi').click();
  await visible('Perkongsian dibatalkan');
  const manual = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Muat turun PNG' }).click();
  assert.deepEqual(readFileSync(await (await manual).path()), png);
  await button('Tutup').click();
  await preview.waitFor({ state: 'hidden' });
  console.log('PASS Paperang PNG, missing logo, cancelled sharing and manual download');

  // Rehearse a small screen without native file sharing and a failed first render.
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Android Mobile' });
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      HTMLCanvasElement.prototype.toBlob = original;
      callback(null);
    };
  });
  await button('Cetak').click();
  await button('Export Paperang').click();
  await visible('Gagal menjana imej resit');
  await button('Cuba lagi').click();
  await preview.waitFor();
  assert.equal(await button('Kongsi').count(), 0);
  const save = page.getByRole('link', { name: 'Muat turun PNG' });
  const rect = await save.boundingBox();
  assert(rect && rect.x >= 0 && rect.x + rect.width <= 390);
  const mobile = page.waitForEvent('download');
  await save.click();
  assert.deepEqual(readFileSync(await (await mobile).path()), png);
  await button('Tutup').click();
  await page.evaluate(() => {
    delete navigator.userAgent;
    delete navigator.share;
    delete navigator.canShare;
  });
  await page.setViewportSize(desktop);
  console.log('PASS mobile Paperang recovery and download without Web Share');
}

async function checkShippingQueue() {
  const target = '/invoices?status=paid&shipping_state=pending';
  const links = page.locator('a[href="' + target + '"]:visible');
  const { invoices: [invoice] } = await snapshot();
  assert.equal(invoice.shipping_required, false);
  await links.filter({ hasText: 'Selesai' }).first().waitFor();
  assert.doesNotMatch(await text(), /0 pesanan perlu dihantar/);
  await navigate(target);
  await visible('Tiada penghantaran tertunggak');
  assert.doesNotMatch(await text(), /Penghantaran: Pending|Belum dipos|Menunjukkan 0 dari 1|Buat Invois Pertama Anda/);
  await button('Lihat Semua Invois').click();
  await visible(invoice.invoice_number);
  assert.equal(new URL(page.url()).search, '');

  // Temporarily switch the same local fixture to free courier delivery.
  await db.exec('BEGIN');
  try {
    await db.query("UPDATE invoices SET shipping_method = 'courier', shipping_required = true WHERE id = $1", [invoice.id]);
    await page.goto(origin + '/');
    await links.filter({ hasText: 'Perlu tindakan' }).first().click();
    await visible('Penapis aktif · Belum dipos', invoice.invoice_number);
    await page.getByPlaceholder('Cari nombor invois atau pembeli...').fill('no-match');
    await visible('Tiada invois sepadan dengan penapis ini.');
    assert.doesNotMatch(await text(), /Tiada penghantaran tertunggak/);
  } finally {
    await db.exec('ROLLBACK');
  }
  await page.goto(origin + '/');
  await links.filter({ hasText: 'Selesai' }).first().waitFor();
  console.log('PASS walk-in, all invoices, pending courier and empty search');
}

async function reports({ stock, balance, revenue, profit, adjusted = false }) {
  const sold = 2 - stock;
  const count = sold ? '1 jualan' : '0 jualan';
  const note = adjusted ? ['Sebelum pelarasan RM'] : [];
  await navigate('/inventory');
  await visible(itemName + (stock ? ' Tersedia' : ' Terjual'), stock + ' unit • ' + stock + ' tersedia');
  assert.equal(await button('Jual Item Ini').isDisabled(), stock === 0);
  await navigate('/sales');
  await visible('Revenue Item RM' + revenue.toFixed(2), count, 'Untung Bersih RM' + profit.toFixed(2),
    sold ? itemName : 'Tiada jualan', ...note);
  await navigate('/wallet');
  await visible('Jumlah Baki (Business) RM ' + balance.toFixed(2));
  await page.getByText('Net', { exact: true }).locator('..').getByText('RM ' + (balance - 100).toFixed(2), { exact: true }).waitFor();
  await button('Tambah Transaksi').click();
  await button('Batal').waitFor();
  assert.equal(await input('Tarikh Transaksi *').inputValue(), today);
  await button('Batal').click();
  await navigate('/');
  await visible('Revenue Item RM ' + revenue.toFixed(2), count, 'Untung Bersih RM ' + profit.toFixed(2),
    'Baki Duit Semasa RM ' + balance.toFixed(2), 'Unit Terjual ' + sold, ...note);
  assert.deepEqual(errors, []);
}

try {
  await initializeDatabase();
  await seed();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  page = await browser.newPage({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });
  // Force a time where the UTC calendar date is still yesterday.
  await page.clock.setFixedTime(new Date(today + 'T01:30:00+08:00'));
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => dialog.accept());
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== 'http://127.0.0.1:54321') return route.abort();
    try {
      const storage = '/storage/v1/object/';
      if (url.pathname.startsWith(storage + 'wallet_receipts/') || url.pathname.startsWith(storage + 'sign/wallet_receipts/')) {
        const signed = url.pathname.startsWith(storage + 'sign/');
        const key = url.pathname.slice(storage.length + (signed ? 5 : 0));
        assert(key.startsWith('wallet_receipts/' + user.id + '/invoice-shares/'));
        assert(key.endsWith('.pdf'));
        if (!signed && req.method() === 'POST') {
          assert(req.postDataBuffer().includes(Buffer.from('%PDF-')));
          assert(req.postDataBuffer().includes(Buffer.from('application/pdf')));
        }
        const headers = { 'access-control-allow-origin': origin };
        if (signed && failInvoiceSigning) return route.fulfill({ status: 400, headers, json: { message: 'Test rejection' } });
        return route.fulfill({ status: 200, headers, json: signed ? { signedURL: '/object/sign/' + key + '?token=test' } : { Key: key } });
      }
      const json = await handle(req);
      return route.fulfill({ status: 200, json, headers: { 'access-control-allow-origin': origin } });
    } catch (e) {
      if (url.pathname.endsWith('/clients') && e.code === '23505' && e.message.includes('uq_clients_user_email')) {
        return route.fulfill({status:409,json:{code:e.code,message:e.message},headers:{'access-control-allow-origin':origin}});
      }
      console.log('Unexpected API error', url.pathname, e.message);
      errors.push(e.message);
      return route.fulfill({ status: 400, json: { message: e.message } });
    }
  });
  // A recipient opens a shared URL in a fresh browser without an owner session.
  for (const prefix of ['/cat/', '/c/']) {
    const response = await page.goto(origin + prefix + 'test-public');
    assert.equal(response.status(), 200);
    const heading = page.getByRole('heading', { name: 'Katalog Ujian', exact: true });
    await heading.waitFor();
    await page.reload();
    await heading.waitFor();
    assert.equal(await page.locator('input[type=email]').count(), 0);
  }
  console.log('PASS direct catalog links and refresh before login');
  await page.goto(origin + '/inventory');
  await page.locator('input[type=email]').fill(user.email);
  const password = page.locator('input[type=password]');
  await password.fill('test-password');
  await password.press('Enter');
  await button('Tambah Item').waitFor();
  await checkOptionalClientEmail();
  await page.goto(origin + '/inventory');
  await button('Tambah Item').waitFor();
  const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  await visible('RareBits Bisness Versi ' + version);
  assert.equal(await page.getByText('Versi ' + version, { exact: true }).count(), 1);
  await page.goto(origin + '/inventory');
  await button('Tambah Item').click();
  await input('Nama Item *').fill(itemName);
  await input('Kuantiti (Stok) *').fill('2');
  await input('Harga Kos *').fill('10');
  await input('Harga Jual *').fill('25');
  await button('Tambah').click();
  await page.getByRole('heading', { name: itemName, exact: true }).waitFor();
  await state('create', 2, 100, undefined, undefined, 0);
  await visible('SKU: RB-000001');
  const editorStatus = page.locator('select').filter({has:page.locator('option[value="reserved"]')}).last();
  const editStock = () => page.getByRole('heading',{name:itemName,exact:true}).click();
  await editStock();
  await editorStatus.selectOption('reserved');
  assert.equal(Number(await input('Harga Jual *').inputValue()),25);
  await button('Tambah Reservation').click();
  await button('Simpan').click();
  await button('Kemas Kini').click();
  await button('Kemas Kini').waitFor({state:'hidden'});
  const heldItem = (await snapshot()).items[0];
  assert.deepEqual([heldItem.selling_price,heldItem.quantity_reserved],[25,1]);
  await page.reload();
  await visible('Sebahagian Reserved','1 reserved, 1 tempahan','1 tersedia');
  assert.equal(await button('Jual Item Ini').isEnabled(),true);
  await editStock();
  await visible('Status Sebahagian Reserved');
  assert.equal(Number(await input('Harga Jual *').inputValue()),25);
  await input('Harga Jual *').fill('25.75');
  await editorStatus.selectOption('tersedia');
  assert.equal(await input('Harga Jual *').inputValue(),'25.75');
  await input('Harga Jual *').fill('25');
  await button('Kemas Kini').click();
  await button('Kemas Kini').waitFor({state:'hidden'});
  const releasedItem = (await snapshot()).items[0];
  assert.deepEqual([releasedItem.selling_price,releasedItem.quantity_reserved],[25,0]);
  console.log('PASS selling price survives reservation, save, reload and release including edited cents');
  const desktopSize = page.viewportSize();
  await db.exec("BEGIN; RESET ROLE; SET LOCAL request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';");
  try {
    await db.query("INSERT INTO items(user_id,name,quantity,status) VALUES ($1,'Legacy SKU',1,'tersedia')", [user.id]);
    await db.exec("SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='" + user.id + "'");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.getByRole('heading', { name: 'Legacy SKU', exact: true }).waitFor();
    await button('Jana SKU').click();
    await page.getByRole('checkbox', { name: /Legacy SKU/ }).check();
    await button('Pratonton SKU').click();
    await button('Sahkan 1 SKU').waitFor();
    await visible('RB-000002');
    assert.equal((await db.query("SELECT sku FROM items WHERE name='Legacy SKU'")).rows[0].sku, null);
    await button('Ubah pilihan').click();
    await button('Pratonton SKU').click();
    await button('Sahkan 1 SKU').click();
    await visible('SKU: RB-000002');
    assert.equal((await db.query("SELECT sku FROM items WHERE name='Legacy SKU'")).rows[0].sku, 'RB-000002');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally {
    await db.exec('ROLLBACK');
    await page.setViewportSize(desktopSize);
  }
  console.log('PASS automatic SKU and mobile preview before selective assignment');
  await page.reload();
  await page.getByRole('heading', { name: itemName, exact: true }).click();
  const skuField = page.getByLabel('SKU', { exact: true });
  assert.equal(await skuField.inputValue(), 'RB-000001');
  await skuField.fill(' geats-01 ');
  await button('Kemas Kini').click();
  await button('Kemas Kini').waitFor({ state: 'hidden' });
  await visible('SKU: GEATS-01');
  const skuSearch = page.getByPlaceholder('Cari nama, SKU, kategori atau lokasi...');
  await skuSearch.fill('geats-01');
  await page.getByRole('heading', { name: itemName, exact: true }).waitFor();
  assert.equal((await snapshot()).items[0].sku, 'GEATS-01');
  await skuSearch.clear();
  console.log('PASS manual SKU edits and inventory search');
  // Legacy manual sales may have positive historical quantity. Never resell it.
  await db.exec("BEGIN; UPDATE items SET status='terjual';");
  try {
    await page.reload();
    await visible(itemName + ' Terjual', '2 unit • 0 tersedia');
    assert.equal(await button('Jual Item Ini').isDisabled(), true);
    await page.getByRole('heading', { name: itemName, exact: true }).click();
    await visible('Status Terjual Jumlah Stok 2', 'Available 0 unit');
    await button('Batal').click();
  } finally {
    await db.exec('ROLLBACK');
  }
  console.log('PASS sold stock unavailable in inventory and editor');
  // Editing unrelated details must keep the buyer's original reservation.
  const held = await db.query(`
    INSERT INTO inventory_reservations(item_id,customer_id,quantity_reserved,note)
    SELECT i.id,c.id,1,'Keep this hold' FROM items i CROSS JOIN clients c RETURNING *
  `);
  await page.reload();
  await visible('1 reserved, 1 tempahan');
  await page.getByRole('heading', { name: itemName, exact: true }).click();
  await visible('Available 1 unit', 'TEMPAHAN 1');
  await input('Harga Kos *').fill('11');
  await button('Kemas Kini').click();
  await button('Kemas Kini').waitFor({ state: 'hidden' });
  assert.equal((await snapshot()).items[0].cost_price, 11);
  assert.deepEqual((await db.query('SELECT * FROM inventory_reservations')).rows, held.rows);
  await db.exec('DELETE FROM inventory_reservations; UPDATE items SET cost_price=10;');
  await page.reload();
  await page.getByRole('heading', { name: itemName, exact: true }).waitFor();
  console.log('PASS reserved item edit preserves original hold and available stock');
  await checkPageScroll();
  await button('Jual Item Ini').click();
  await page.getByText(itemName, { exact: true }).first().waitFor();
  const quantity = page.locator('input[type=number][min="1"][max="2"]');
  await quantity.press('ArrowUp');
  await quantity.blur();
  assert.equal(await quantity.inputValue(), '2');
  await visible('Subtotal: 50.00');
  // The second click must not start another draft while stock is being verified.
  await button('Simpan Invois').dblclick();
  await button('Muktamadkan').waitFor();
  const invoiceUrl = page.url();
  await state('draft', 2, 100, 'draft', 50, 0);
  await button('Muktamadkan').click();
  await button('Tandai Dibayar').waitFor();
  await state('finalized', 2, 100, 'finalized', 50, 0);
  await button('Tandai Dibayar').click();
  await button('Batalkan Bayaran').waitFor();
  await state('paid', 0, 150, 'paid', 50, 1);
  await checkWhatsApp();
  await checkPaperang();
  await reports({ stock: 0, balance: 150, revenue: 50, profit: 30 });
  await checkShippingQueue();
  await navigate('/inventory');
  await page.reload();
  await visible(itemName + ' Terjual', '0 unit • 0 tersedia');
  await page.getByRole('heading', { name: itemName, exact: true }).click();
  await visible('Status Terjual Jumlah Stok 0', 'Available 0 unit');
  assert.equal(await input('Kuantiti (Stok) *').inputValue(), '0');
  await button('Batal').click();
  await page.goto(invoiceUrl);
  await button('Batalkan Bayaran').click();
  await button('Tandai Dibayar').waitFor();
  await state('reversed', 2, 100, 'finalized', 50, 2);
  await reports({ stock: 2, balance: 100, revenue: 0, profit: 0 });
  await page.goto(invoiceUrl);
  await button('Tandai Dibayar').click();
  await button('Batalkan Bayaran').waitFor();
  await state('repaid', 0, 150, 'paid', 50, 3);
  await button('Adjust Price').click();
  await input('Amaun Pelarasan (RM) *').fill('5');
  await button('Simpan Pelarasan').click();
  await button('Simpan Pelarasan').waitFor({ state: 'hidden' });
  await state('goodwill', 0, 145, 'paid', 45, 4);
  await button('Return Item').click();
  const amount = input('Amaun Refund (RM) *');
  assert.equal(await amount.inputValue(), '25.00');
  await input('Kuantiti Return *').fill('2');
  assert.equal(await amount.inputValue(), '45.00');
  await input('Kuantiti Return *').fill('1');
  assert.equal(await amount.inputValue(), '25.00');
  await button('Process Return').click();
  await button('Process Return').waitFor({ state: 'hidden' });
  await state('partial return', 1, 120, 'partially_returned', 20, 5);
  await page.reload();
  await visible('Invois Separa Pulang', 'Final Paid: 20.00');
  await reports({ stock: 1, balance: 120, revenue: 25, profit: 10, adjusted: true });
  await page.goto(invoiceUrl);
  await button('Return Item').click();
  assert.equal(await amount.inputValue(), '20.00');
  await button('Process Return').click();
  await button('Process Return').waitFor({ state: 'hidden' });
  await page.reload();
  await visible('Status Dipulangkan', 'Final Paid: 0.00');
  await state('full return after reload', 2, 100, 'returned', 0, 6);
  await reports({ stock: 2, balance: 100, revenue: 5, profit: 0, adjusted: true });
  const { refunds, returns } = await snapshot();
  assert.equal(returns.length, 2);
  assert.equal(refunds.filter(row => row.refund_type === 'goodwill').length, 1);
  await navigate('/inventory');
  await button('Jual Item Ini').click();
  await page.getByText(itemName, { exact: true }).first().waitFor();
  await quantity.waitFor();
  assert.equal(await quantity.inputValue(), '1');
  assert.deepEqual(errors, []);
  console.log('PASS Inventory, Sales, Wallet, Dashboard and repeat quick sale');

  await navigate('/settings');
  await page.getByRole('tab', { name: 'Keselamatan Data' }).click();
  const media = page.locator('#include-media-backup');
  assert.equal(await media.getAttribute('aria-checked'), 'true');
  await visible('ZIP ini tidak memulihkan laman Kedai Online');
  await button('Muat turun ZIP dengan media').waitFor();
  await media.click();
  await visible('Fail ini tidak boleh digunakan untuk pemulihan penuh akaun.');
  await button('Eksport data sahaja').waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Buka menu').click();
  const versionLabel = page.getByText('Versi ' + version, { exact: true });
  await page.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().left >= 0);
  const rect = await versionLabel.boundingBox();
  assert(rect && rect.x >= 0 && rect.y > 0 && rect.y + rect.height <= 844 && rect.x + rect.width <= 390);
  assert.deepEqual(errors, []);
  console.log('PASS backup choices and mobile footer');

  await page.goto(origin + '/inventory');
  await button('Tambah Variasi').click();
  await page.getByLabel('Nama produk', { exact:true }).fill('Core ID');
  await page.getByLabel('Character', { exact:true }).fill('Rider');
  await page.getByLabel('Condition', { exact:true }).fill('Loose');
  await page.getByLabel('Kos (RM)', { exact:true }).fill('10');
  await page.getByLabel('Harga jual (RM)', { exact:true }).fill('25');
  await button('Salin baris').click();
  await visible('Kombinasi berulang');
  assert.equal(await button('Semak 2 variasi').isDisabled(),true);
  await page.getByLabel('Condition', { exact:true }).last().fill('Boxed');
  await button('Semak 2 variasi').click();
  await visible('Core ID', 'Rider / Boxed');
  await button('Sunting').click();
  await page.getByText('Tampal daripada spreadsheet').click();
  await page.getByLabel('Senarai atribut').fill(Array.from({length:18},(_,i)=>'Rider '+i+'\tLoose').join('\n'));
  await button('Masukkan baris').click();
  const dialog = page.getByRole('alertdialog');
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await button('Semak 20 variasi').click();
  await visible('20 unit');
  await button('Simpan 20 variasi').click();
  const groupButton = page.getByRole('button', { name:/Core ID.*20 variasi/ });
  await groupButton.waitFor();
  assert.equal(await groupButton.getAttribute('aria-expanded'),'false');
  const standalone = page.getByRole('heading',{ name:itemName, exact:true });
  assert.equal(await standalone.count(),0);
  await groupButton.click();
  await visible('Core ID — Rider / Boxed');
  assert.equal(await standalone.count(),0);
  await button('Setiap item').click();
  await standalone.waitFor();
  await page.reload();
  await visible('Core ID — Rider / Boxed');
  assert.equal(await button('Setiap item').getAttribute('aria-pressed'),'true');
  await button('Berkumpulan').click();
  await groupButton.waitFor();
  const searchGroup = page.getByPlaceholder('Cari nama, SKU, kategori atau lokasi...');
  await searchGroup.fill(itemName);
  await visible('Tiada kumpulan sepadan');
  await button('Lihat setiap item').click();
  await standalone.waitFor();
  await button('Berkumpulan').click();
  await searchGroup.fill('Boxed');
  await visible('1 variasi sepadan','Core ID — Rider / Boxed');
  assert.equal(await page.getByRole('heading',{name:/Core ID — Rider \/ Loose/}).count(),0);
  await searchGroup.fill('');
  await groupButton.waitFor();
  const saved = (await snapshot()).items.filter(i => i.name.startsWith('Core ID'));
  assert.equal(saved.length,20);
  assert.equal(new Set(saved.map(i=>i.sku)).size,20);
  assert.deepEqual(errors, []);
  console.log('PASS mobile copy, duplicate check, spreadsheet paste, preview, 20 items with SKUs');

  const beforeLink = await snapshot();
  await button('Gabung Item').click();
  const attachDialog = page.getByRole('alertdialog');
  await attachDialog.getByRole('checkbox',{ name:/Stock 2D/ }).check();
  assert.equal(await attachDialog.getByRole('checkbox').count(),1);
  await button('Teruskan').click();
  await attachDialog.locator('select').selectOption({index:1});
  await attachDialog.getByLabel('Character',{exact:true}).fill('Rider');
  await attachDialog.getByLabel('Condition',{exact:true}).fill('  loose ');
  await visible('Kombinasi sudah digunakan');
  assert.equal(await button('Pratonton').isDisabled(),true);
  await attachDialog.getByLabel('Condition',{exact:true}).fill('Used');
  await button('Pratonton').click();
  await visible('Semak pengelompokan','Tambah kepada','Used');
  assert.ok(await attachDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.deepEqual(await snapshot(),beforeLink);
  await button('Sahkan gabungan').click();
  await page.getByRole('button',{name:/Core ID.*21 variasi/}).waitFor();
  await searchGroup.fill('Used');
  await visible('1 variasi sepadan','Condition · Used','Stock 2D');
  assert.deepEqual(await snapshot(),beforeLink);
  assert.deepEqual(errors, []);
  console.log('PASS existing item preview, conflict, append, search and unchanged sales history');

  // Two siblings in one payment. Keep selection while filtering by each SKU.
  const siblings = ['Loose','Boxed'].map(label => saved.find(i => i.name === 'Core ID — Rider / ' + label));
  // Older variants can have identical item names. The cashier must see both codes.
  await db.query("UPDATE items SET name='Same rider' WHERE id IN ($1,$2)",siblings.map(v => v.id));
  await page.reload();
  await button('Pilih Banyak').click();
  for (const variant of siblings) {
    await searchGroup.fill(variant.sku);
    await page.getByRole('heading',{name:'Same rider',exact:true}).click();
  }
  await visible('2 dipilih');
  await button('Buat Invois').click();
  await visible('Subtotal: 50.00', ...siblings.map(v => 'SKU: ' + v.sku));
  await button('Simpan Invois').click();
  await button('Muktamadkan').click();
  await button('Tandai Dibayar').click();
  await button('Batalkan Bayaran').waitFor();
  const variantSale = await snapshot();
  const paidVariant = variantSale.invoices.find(inv => inv.status === 'paid');
  const soldLines = variantSale.lines.filter(line => line.invoice_id === paidVariant.id);
  assert.deepEqual(soldLines.map(l => l.item_id).sort(),siblings.map(v => v.id).sort());
  const stockFor = (snap, id) => snap.items.find(i => i.id === id).quantity;
  assert.deepEqual(siblings.map(v => stockFor(variantSale,v.id)),[0,0]);
  assert.equal(variantSale.wallet.balance, beforeLink.wallet.balance + 50);
  await button('Return Item').click();
  const returnSelect = page.getByText('Item Dipulangkan *',{exact:true}).locator('..').locator('select');
  for (const variant of siblings) {
    const option = returnSelect.locator('option').filter({ hasText:'SKU: ' + variant.sku });
    assert.equal(await option.getAttribute('value'),soldLines.find(line => line.item_id === variant.id).id);
  }
  await returnSelect.selectOption({ label:await returnSelect.locator('option').filter({hasText:siblings[1].sku}).innerText() });
  assert.equal(await input('Amaun Refund (RM) *').inputValue(),'25.00');
  await button('Process Return').click();
  await button('Process Return').waitFor({state:'hidden'});
  await visible('Invois Separa Pulang','Final Paid: 25.00');
  const returnedVariant = await snapshot();
  assert.equal(returnedVariant.wallet.balance, beforeLink.wallet.balance + 25);
  assert.equal(returnedVariant.transactions.length, beforeLink.transactions.length + 2);
  for (const item of beforeLink.items) {
    assert.equal(stockFor(returnedVariant,item.id),item.quantity - Number(item.id === siblings[0].id));
  }
  await page.goto(origin + '/inventory');
  const afterSale = page.getByRole('button',{name:/Core ID.*21 variasi/});
  await afterSale.waitFor();
  assert.match(await afterSale.innerText(),/Stok\s+21\b/);
  await searchGroup.fill(siblings[0].sku);
  await visible('Same rider Terjual','0 unit • 0 tersedia');
  await searchGroup.fill(siblings[1].sku);
  await visible('Same rider Tersedia','1 unit • 1 tersedia');
  assert.deepEqual(errors, []);
  console.log('PASS two variants on one invoice, selective restock, wallet and refreshed grouped stock');
} catch (e) {
  console.error(e.message.slice(0, 500), errors);
  if (page) console.log((await text()).slice(-1050));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
  await db.close();
}
