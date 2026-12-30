// Run from a disposable directory using the same schema and PGlite as sales-flow.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { preview } from 'vite';
import { db, initializeDatabase, owner } from './fixture.mjs';
import { handle, seed, user } from './sales-api.mjs';

const { chromium } = createRequire(resolve('package.json'))('playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const origin = 'http://127.0.0.1:4218';
const api = 'http://127.0.0.1:54321';
const server = await preview({ root, configFile: false, preview: { host: '127.0.0.1', port: 4218, strictPort: true } });
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const receipt = owner + '/test-receipt.png';
const signPath = '/object/sign/wallet_receipts/' + receipt;
const errors = [];
let browser, page;
const button = name => page.getByRole('button', { name, exact: true }).first();
const sql = async (statement, params) => (await db.query(statement, params)).rows;

// Exercise page two and a purchase after a partial return without customer data.
const clients = Array.from({ length: 11 }, (_, i) => ({
  id: String(i + 1), name: 'Pembeli ' + String(i + 1).padStart(2, '0'), email: 'demo' + i + '@example.test',
}));
let failedReportPath;
let failStats = false;
let failReminders = false;
let rejectPreference = false;
const preferenceWrites = [];
async function checkPlugins() {
  const toggle = page.getByRole('switch', { name: 'Tournament Manager' });
  const menu = page.locator('aside a[href="/plugins/tournament"]');
  await page.goto(origin + '/plugins');
  await menu.first().waitFor({ state: 'attached' });
  await toggle.click();
  await button('Batal').click();
  assert.equal(preferenceWrites.length, 0);
  await toggle.click();
  await button('Nyahaktifkan').click();
  await page.getByRole('switch', { checked: false }).waitFor();
  assert.equal(await menu.count(), 0);
  assert.equal(await page.getByText('Buka Plugin').count(), 0);
  assert.equal(await page.locator('aside a[href="/plugins"]').count(), 1);
  await page.reload();
  await page.getByRole('switch', { checked: false }).waitFor();
  for (const suffix of ['', '/create', '/example']) {
    await page.goto(origin + '/plugins/tournament' + suffix);
    await page.getByText(/Plugin ini dinyahaktifkan untuk akaun anda/).waitFor();
  }
  await page.goto(origin + '/tournament/public-demo');
  await page.getByRole('heading', { name: 'Demo Spectator' }).waitFor();
  const guest = await browser.newPage({ serviceWorkers: 'block' });
  await guest.route('**/*', respond);
  await guest.goto(origin + '/tournament/public-demo');
  await guest.getByRole('heading', { name: 'Demo Spectator' }).waitFor({ timeout: 8000 });
  await guest.close();
  await page.goto(origin + '/plugins');
  rejectPreference = true;
  await toggle.click();
  await page.getByText(/Tetapan gagal disimpan/).waitFor();
  assert.equal(await toggle.isChecked(), false);
  rejectPreference = false;
  await toggle.click();
  await page.getByText('Buka Plugin').waitFor();
  await menu.first().waitFor({ state: 'attached' });
  await page.reload();
  await page.getByRole('switch', { checked: true }).waitFor();
  assert.deepEqual(preferenceWrites, [false, true]);
  console.log('PASS plugin cancel, disable, refresh, internal routes, public spectators, failed save and re-enable');
}

async function checkClientList() {
  failStats = true;
  await page.goto(origin + '/clients');
  await page.getByText('Gagal memuatkan maklumat pelanggan.').waitFor();
  assert.equal(await page.getByText('Tiada pelanggan ditemui.').count(), 0);
  failStats = false;
  await button('Cuba lagi').click();
  const buyer = page.getByRole('row').filter({ hasText: 'Pembeli 01' });
  await buyer.getByText('RM30.00').waitFor();
  await button('Halaman seterusnya').click();
  await page.getByText('Pembeli 11').waitFor();
  const search = page.getByPlaceholder('Cari pelanggan...');
  await search.fill('demo0@');
  await buyer.getByText('RM30.00').waitFor();
  await search.fill('missing');
  await page.getByText('Tiada pelanggan ditemui.').waitFor();
  await search.clear();
  await page.getByText('Halaman 1 dari 2').waitFor();
  await page.getByLabel('Pelanggan setiap halaman').selectOption('50');
  await page.getByText('Pembeli 11').waitFor();
  assert.equal(await page.locator('tbody tr').count(), 11);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log('PASS mobile client totals, retry, page-two search, empty result and page size');
}

async function prepare() {
  await initializeDatabase();
  await seed();
  await db.exec(`
    INSERT INTO invoices (user_id, invoice_number, status, shipping_method, shipping_required)
      VALUES (auth.uid(), 'TEST-MOBILE', 'draft', 'walk_in', false);
    INSERT INTO invoice_share_links (short_code, user_id, invoice_id, target_url, expires_at)
      SELECT code, auth.uid(), id, '${api}/sample-invoice.png', expires FROM invoices
      CROSS JOIN (VALUES ('demo-valid', now()+interval '1 day'), ('demo-expired', now()-interval '1 day')) AS links(code, expires);
    INSERT INTO reminders (user_id, title, start_date, due_date, is_completed)
      VALUES (auth.uid(), 'Semak resit ujian', current_date, current_date, false);
    INSERT INTO transactions (user_id, wallet_id, type, amount, transaction_date, description,
      receipt_path, receipt_name, receipt_mime, receipt_size_bytes)
      SELECT auth.uid(), id, 'sale', 25, current_date, 'Pembayaran ujian', '${receipt}',
      'test-receipt.png', 'image/png', ${image.length} FROM wallets;
  `);
}

let sellerState = null;
const restoreRequests = [];
const checksum = 'a'.repeat(64);

async function respond(route) {
  const req = route.request();
  const { origin: requestOrigin, pathname } = new URL(req.url());
  if (requestOrigin === origin) return route.continue();
  if (requestOrigin !== api) return route.abort();
  const headers = { 'access-control-allow-origin': origin };
  try {
    if (req.method() === 'GET' && (pathname === '/sample-invoice.png' || pathname === '/storage/v1' + signPath)) {
      return route.fulfill({ status: 200, headers, contentType: 'image/png', body: image });
    }
    let json;
    if (pathname === '/rest/v1/rpc/seller_session_v1') {
      return route.fulfill({ status: 200, headers, body: JSON.stringify(sellerState), contentType: 'application/json' });
    }
    if (pathname === '/rest/v1/rpc/accept_seller_invite_v1') {
      assert.equal(sellerState, false);
      sellerState = req.postDataJSON().p_token === 'a'.repeat(64);
      return route.fulfill({ status: 200, headers, json: sellerState });
    }
    if (pathname === '/auth/v1/user' && req.method() === 'PUT') {
      const { data } = req.postDataJSON();
      assert.deepEqual(Object.keys(data), ['rarebit_plugin_tournament']);
      if (rejectPreference) return route.fulfill({ status: 400, headers, json: { message: 'Test rejection' } });
      preferenceWrites.push(data.rarebit_plugin_tournament);
      Object.assign(user.user_metadata, data);
      return route.fulfill({ status: 200, headers, json: user });
    }
    if (pathname === '/rest/v1/rpc/get_tournament_public_view') {
      assert.equal(req.postDataJSON().p_public_code, 'public-demo');
      return route.fulfill({ status: 200, headers, json: { tournament: { name: 'Demo Spectator' } } });
    }
    const stats = pathname === '/rest/v1/invoices' && new URL(req.url()).searchParams.get('client_id') === 'not.is.null';
    if (pathname === failedReportPath || (stats && failStats) || (pathname === '/rest/v1/reminders' && failReminders)) {
      return route.fulfill({ status: 503, headers, json: { message: 'Temporary test failure' } });
    }
    if (pathname === '/rest/v1/clients') {
      json = clients;
    } else if (stats) {
      json = [{ client_id: clients[0].id, status: 'partially_returned', total_amount: 50, returned_total: 20 }];
    } else if (pathname === '/functions/v1/restore-full-backup-to-account') {
      const request = new Request(req.url(), { method: 'POST', headers: req.headers(), body: req.postDataBuffer() });
      const fields = await request.formData();
      restoreRequests.push([fields.get('dry_run'), fields.get('force_wipe')]);
      assert.equal(fields.get('restore_mode'), 'disaster');
      assert.equal(fields.get('backup_checksum'), checksum);
      json = {
        ok: true, recovery_version: 2, new_user_id: user.id, source_backup_checksum: checksum,
        dry_run: fields.get('dry_run') === 'true', force_wipe: fields.get('force_wipe') === 'true',
        media: { failed_count: 0, skipped_existing_count: 0, would_upload_count: 0 },
        data: { failed_count: 0, skipped_missing_parent_count: 0, skipped_locked_count: 0, would_insert_count: 1 },
        reconciliation: { db: { unaccounted_rows_total: 0 }, media: { unaccounted_files_total: 0 } },
      };
    } else if (pathname === '/rest/v1/rpc/resolve_invoice_share_link') {
      json = await sql('SELECT * FROM resolve_invoice_share_link($1)', [req.postDataJSON().p_short_code]);
    } else if (pathname === '/storage/v1' + signPath && req.method() === 'POST') {
      json = { signedURL: signPath + '?token=local' };
    } else if (pathname === '/rest/v1/reminders' && req.method() === 'GET') {
      json = await sql('SELECT * FROM reminders WHERE user_id=auth.uid()');
    } else if (pathname === '/auth/v1/logout') {
      json = {};
    } else {
      json = await handle(req);
    }
    return route.fulfill({ status: 200, headers, json });
  } catch (error) {
    errors.push(error.message);
    return route.fulfill({ status: 400, headers, json: { message: error.message } });
  }
}

try {
  await prepare();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    timezoneId: 'Asia/Kuala_Lumpur', serviceWorkers: 'block',
  });
  await context.route('**/*', respond);
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/i/demo-expired');
  await page.getByText('Link invois tidak sah atau tamat tempoh.').waitFor();
  await page.goto(origin + '/i/demo-valid');
  await page.waitForURL(api + '/sample-invoice.png');
  await page.locator('img').evaluate(img => img.decode());
  const links = await sql('SELECT access_count FROM invoice_share_links ORDER BY short_code');
  assert.deepEqual(links.map(row => row.access_count), [0, 1]);
  console.log('PASS mobile invoice links before login');

  await page.goto(origin + '/reminders');
  await page.locator('input[type=email]').fill(user.email);
  await page.locator('input[type=password]').fill('local-test');
  await page.locator('input[type=password]').press('Enter');
  await page.getByText('Akses belum dapat disahkan').waitFor();
  assert.equal(await button('Buka menu').count(),0);
  sellerState = false;
  await button('Semak semula').click();
  await page.getByText('Akses penjual diperlukan').waitFor();
  await page.goto(origin + '/wallet');
  await page.getByText('Akses penjual diperlukan').waitFor();
  assert.equal(await button('Buka menu').count(),0);
  await page.locator('#seller-code').fill('b'.repeat(64));
  await button('Terima jemputan').click();
  await page.getByText(/Jemputan tidak dapat diterima/).waitFor();
  await page.locator('#seller-code').fill('a'.repeat(64));
  await button('Terima jemputan').click();
  console.log('PASS missing permission, denied direct access and one-time seller activation');
  await button('Buka menu').waitFor();
  for (const [path, endpoint, error, heading] of [
    ['/sales', 'invoice_items', 'Gagal memuatkan laporan jualan.', /Senarai Jualan/],
    ['/', 'transactions', 'Gagal memuatkan ringkasan kewangan.', /Selamat Kembali/],
  ]) {
    failedReportPath = '/rest/v1/' + endpoint;
    await page.goto(origin + path);
    await page.getByText(error, { exact: true }).waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(), /RM\s*0\.00|Tiada jualan/);
    failedReportPath = undefined;
    await button('Cuba lagi').click();
    await page.getByRole('heading', { name: heading }).first().waitFor();
  }
  console.log('PASS failed reports do not show zero totals and recover on retry');
  await checkPlugins();
  await checkClientList();
  failReminders = true;
  await page.goto(origin + '/reminders');
  await page.getByText('Gagal memuatkan peringatan.').waitFor();
  failReminders = false;
  await button('Cuba lagi').click();
  await page.getByText('Semak resit ujian', { exact: true }).first().waitFor();
  const completed = page.getByRole('checkbox').first();
  await Promise.all([
    page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/rest/v1/reminders')),
    completed.click(),
  ]);
  assert.equal((await sql('SELECT is_completed FROM reminders'))[0].is_completed, true);
  await page.reload();
  await completed.waitFor();
  assert.equal(await completed.getAttribute('aria-checked'), 'true');
  console.log('PASS reminder completion after reload');

  await page.goto(origin + '/wallet/receipts');
  await button('Lihat').click();
  await page.getByAltText('test-receipt.png').evaluate(img => img.decode());
  await button('Tutup').click();
  const zipDownload = page.waitForEvent('download');
  await button('Muat Turun Ikut Filter').click();
  const zip = await JSZip.loadAsync(readFileSync(await (await zipDownload).path()));
  assert.deepEqual(await zip.file('receipts/test-receipt.png').async('nodebuffer'), image);
  assert((await zip.file('manifest.csv').async('string')).includes('test-receipt.png'));
  console.log('PASS receipt preview and ZIP download');
  const popups = [];
  page.on('popup', popup => popups.push(popup));
  const single = page.waitForEvent('download');
  await button('Muat Turun').click();
  const saved = await single;
  assert.equal(saved.suggestedFilename(), 'test-receipt.png');
  assert.deepEqual(readFileSync(await saved.path()), image);
  assert.equal(popups.length, 0);
  assert.equal(await page.getByText('Popup disekat').count(), 0);
  console.log('PASS individual receipt download without popup');

  // Record a January posting in February. The selected month and export must agree.
  await db.exec(`UPDATE transactions SET transaction_date = '2026-01-31',
    created_at = '2026-02-01 01:30:00+08', description = 'Receipt #25'`);
  await page.goto(origin + '/wallet');
  await button('Export CSV').waitFor();
  await page.locator('input[type=date]').first().fill('2026-01-01');
  await page.getByText('Net', { exact: true }).locator('..').getByText('RM 25.00').waitFor();
  const statement = page.waitForEvent('download');
  await button('Export CSV').click();
  const csv = readFileSync(await (await statement).path(), 'utf8');
  assert(csv.includes('"Net","25.00"') && csv.includes('"2026-01-31"') && csv.includes('Receipt #25'));
  await page.locator('input[type=date]').first().fill('2026-02-01');
  await page.getByText('Net', { exact: true }).locator('..').getByText('RM 0.00').waitFor();
  console.log('PASS wallet month boundary, backdated posting and CSV');

  await page.goto(origin + '/settings');
  await page.getByRole('tab', { name: 'Keselamatan Data' }).click();
  const backup = new JSZip();
  backup.file('metadata.json', JSON.stringify({ checksum, media_included: true, media_count: 0,
    exported_tables: { inventory: { source_table: 'items', row_count: 1 } } }));
  backup.file('json/inventory.json', JSON.stringify([{ name: 'Test' }]));
  backup.file('media_manifest.json', JSON.stringify({ files: [], warnings: [] }));
  await page.locator('#restore-preview-upload').setInputFiles({
    name: 'local-test.zip', mimeType: 'application/zip', buffer: await backup.generateAsync({ type: 'nodebuffer' }),
  });
  await button('Disaster Restore (Cross-Account)').click();
  await button('Semak dahulu').click();
  await button('Pulihkan sekarang').waitFor();
  assert.deepEqual(restoreRequests, [['true', 'false']]);
  const confirm = page.getByRole('alertdialog');
  await confirm.getByRole('checkbox').check();
  await button('Semak dahulu').waitFor();
  assert.equal(await button('Pulihkan sekarang').count(), 0);
  await confirm.getByRole('checkbox').uncheck();
  await button('Semak dahulu').click();
  await button('Pulihkan sekarang').click();
  await confirm.waitFor({ state: 'hidden' });
  assert.deepEqual(restoreRequests, [['true', 'false'], ['true', 'false'], ['false', 'false']]);
  console.log('PASS restore review, invalidated plan and separate confirmation against a simulated handler');

  await page.locator('header button[aria-haspopup=menu]').click();
  await page.getByText('Log Keluar', { exact: true }).click();
  await page.locator('input[type=email]').waitFor();
  await page.reload();
  await page.locator('input[type=email]').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS signed out after refresh');
} catch (error) {
  console.error(error.message.slice(0, 400), errors);
  if (page) console.log((await page.locator('body').innerText()).slice(-520));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
  await db.close();
}
