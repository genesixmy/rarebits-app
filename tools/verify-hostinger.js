// Read-only verification of a RareBits static release. Never send the ZIP or
// local environment settings to the host. Only request known public app files.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import JSZip from 'jszip';

const origin = 'https://app.genesix.my';
const archive = process.argv[2];
assert(archive, 'Usage: node tools/verify-hostinger.js build/hostinger/RareBits-<version>-<commit>-Hostinger.zip');
const installer = basename(archive);
assert(/^RareBits-\d+\.\d+\.\d+-[a-f0-9]{7,40}-Hostinger\.zip$/.test(installer), 'Expected a RareBits release ZIP');
const zip = await JSZip.loadAsync(await readFile(archive), { checkCRC32: true });
const files = Object.keys(zip.files).filter(name => !zip.files[name].dir);
assert(zip.file('.htaccess') && zip.file('index.html'), 'Incomplete release');
for (const file of files) {
  assert(/^(?:\.htaccess|index\.html|llms\.txt|assets\/[\w.-]+\.(?:js|css))$/.test(file), 'Unexpected ZIP entry');
}

const request = (name, method = 'GET') => fetch(origin + '/' + name, {
  method, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(15000),
});
const problems = [];
const routes = ['', 'cat/test-public', 'c/test-public', 'i/route-check', 'inventory', 'invoices', 'reminders', 'wallet/receipts'];
const assets = files.filter(name => name.startsWith('assets/'));
assert(assets.length && assets.some(file => file.endsWith('.css')) && assets.some(file => file.endsWith('.js')));
const checks = [...routes, ...assets];
let matched = 0;
for (let i = 0; i < checks.length; i += 3) {
  await Promise.all(checks.slice(i, i + 3).map(async name => {
    const asset = name.startsWith('assets/');
    const expected = await zip.file(asset ? name : 'index.html').async('nodebuffer');
    const response = await request(name);
    const body = Buffer.from(await response.arrayBuffer());
    if (response.status !== 200 || !body.equals(expected)) {
      problems.push('Release mismatch at /' + name + ' (HTTP ' + response.status + ')');
    } else {
      matched++;
    }
    if (!name) {
      for (const [key, value] of Object.entries({
        'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
      })) {
        if (response.headers.get(key)?.toLowerCase() !== value.toLowerCase()) problems.push('Check header ' + key);
      }
    }
  }));
}
console.log(matched + '/' + checks.length + ' matching HTML routes and assets for ' + installer);
const status = (await request(installer, 'HEAD')).status;
console.log('Public installer HTTP ' + status);
if (![403, 404, 410].includes(status)) problems.push('Installer access needs review');
if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exitCode = 1;
} else {
  console.log('Static deployment checks passed. Test signed-in features separately.');
}
