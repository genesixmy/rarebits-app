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
console.log('Local server settings and production HTML passed.');
