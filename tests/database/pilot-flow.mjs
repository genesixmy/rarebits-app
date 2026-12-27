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
    if (pathname === '/rest/v1/rpc/resolve_invoice_share_link') {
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
  await button('Buka menu').waitFor();
  await page.goto(origin + '/reminders');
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
