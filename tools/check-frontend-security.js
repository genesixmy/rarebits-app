import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import config from '../vite.config.js';
import pkg from '../package.json' with { type: 'json' };

for (const server of [config.server, config.preview]) {
  assert.equal(server.host, '127.0.0.1');
  assert.equal(server.cors, false);
  assert.deepEqual(server.allowedHosts, []);
  assert.equal(server.headers['Content-Security-Policy'], "frame-ancestors 'none'");
}
for (const script of [pkg.scripts.dev, pkg.scripts.preview]) {
  assert.doesNotMatch(script, /--(?:host|cors)\b/);
}

// This app ships one external module entry. Review additions before relaxing this check.
const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const scripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
assert.equal(scripts.length, 1, 'Expected only the app entry script in dist/index.html');
assert.match(scripts[0], /\bsrc="\/assets\/[\w.-]+\.js"[^>]*>\s*<\/script>$/i);
assert.match(html, /href="\/assets\/[\w.-]+\.css"/i);
assert.doesNotMatch(html, /horizons-|window\.parent\.postMessage|window\.fetch\s*=|template-redirect-url/i);
// Catch builds that omit hidden files. The host must also enable these rules.
const rewrite = readFileSync(new URL('../dist/.htaccess', import.meta.url), 'utf8');
assert.equal(rewrite, readFileSync(new URL('../public/.htaccess', import.meta.url), 'utf8'));
const archiveRule = rewrite.match(/^\s*RewriteRule\s+(\S+)\s+-\s+\[F,L,NC\]/m);
assert(archiveRule && archiveRule.index < rewrite.indexOf('RewriteCond'), 'Protect archives before exempting real files');
const privatePaths = new RegExp(archiveRule[1], 'i');
for (const path of ['RareBits-0.1.1-6a1d1b81-Hostinger.zip', 'release.ZIP', '.trash', '.trash/old/receipt.pdf']) {
  assert(privatePaths.test(path), 'Missing access restriction for ' + path);
}
for (const path of ['assets/app.js', 'cat/sample', 'i/sample', 'index.html']) assert(!privatePaths.test(path));
for (const header of ['X-Content-Type-Options "nosniff"', 'X-Frame-Options "DENY"', 'Referrer-Policy "no-referrer"']) {
  assert(rewrite.includes('Header always set ' + header));
}
const rule = rewrite.match(/^\s*RewriteRule\s+(\S+)\s+index\.html\s+\[L\]/m);
assert(rule, 'Expected an SPA rewrite to index.html');
const routes = new RegExp(rule[1]);
for (const path of ['cat/test-public', 'c/test-public', 'i/test-invoice', 'inventory', 'invoices/test-id']) {
  assert(routes.test(path), 'Missing SPA rewrite for ' + path);
}
for (const path of ['assets/missing.js', 'other/path', '.well-known/test']) assert(!routes.test(path));
console.log('Local server settings, production HTML and SPA rewrite file passed.');
