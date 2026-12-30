// Run the Edge handlers in a Node test worker. Never connect to a Supabase project.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test, after } from 'node:test';
import JSZip from 'jszip';
import { parseBackupZip } from '../src/lib/backup/parseBackupZip.js';

const owner = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const url = 'https://backup.invalid';
const avatar = owner + '-photo.png';
const image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let activeUser = owner;
let handler;
let locked = false;
let permission = { data: true };
const writes = [];
const archiveRows = {
  profiles: [{ id: owner, username: 'Owner', avatar_url: url + '/storage/v1/object/public/avatars/' + avatar }],
  inventory: [{ id: '30000000-0000-4000-8000-000000000001', user_id: owner, name: 'Owner item' },
    { id: '30000000-0000-4000-8000-000000000002', user_id: other, name: 'Other item' }],
  business_snapshots: [],
  restore_events: [],
};

// Return only records matching the filters that the real handler supplies.
function query(table) {
  let rows = [...(archiveRows[table] ?? [])];
  const save = values => {
    const added = [values].flat().map(row => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row }));
    writes.push({ table, added });
    (archiveRows[table] ??= []).push(...added);
    rows = added;
    return chain;
  };
  const chain = {
    select: () => chain, range: () => chain, limit: () => chain, order: () => chain,
    eq(key, value) { rows = rows.filter(row => row[key] === value); return chain; },
    in(key, values) { rows = rows.filter(row => values.includes(row[key])); return chain; },
    not(key) { rows = rows.filter(row => row[key] != null); return chain; },
    gte(key, value) { rows = rows.filter(row => row[key] >= value); return chain; },
    insert: save, upsert: save,
    then(resolve) { resolve({ data: rows, count: rows.length, error: null }); },
  };
  return chain;
}

const client = {
  auth: { getUser: async () => ({ data: { user: { id: activeUser } } }) },
  from: query,
  rpc: async (name, args) => {
    if (name === "seller_session_v1") return permission;
    assert.equal(args.p_user_id, activeUser);
    assert(['try_acquire_restore_lock', 'release_restore_lock'].includes(name));
    locked = name === 'try_acquire_restore_lock';
    return { data: true };
  },
  storage: { from: bucket => ({
    download: async key => {
      assert.equal(bucket, 'avatars');
      assert.equal(key, avatar);
      return { data: new Blob([image]) };
    },
    list: async () => ({ data: [] }),
    upload: async (key, bytes, options) => {
      assert.equal(options.upsert, false);
      assert.deepEqual([...bytes], [...image]);
      writes.push({ table: 'storage', key });
      return { data: { path: key } };
    },
  }) },
};

globalThis.Deno = {
  env: { get: name => ({ SUPABASE_URL: url, SUPABASE_ANON_KEY: 'test', SUPABASE_SERVICE_ROLE_KEY: 'stub', ALLOWED_ORIGINS: 'https://app.example.invalid,https://preview.example.invalid' })[name] },
  serve: fn => { handler = fn; },
};
globalThis.testBackupClient = client;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'npm:@supabase/supabase-js@2.121.0') {
      return { shortCircuit: true, url: 'data:text/javascript,export const createClient=()=>globalThis.testBackupClient' };
    }
    if (specifier === 'npm:jszip@3.10.1') return next('jszip', context);
    return next(specifier, context);
  },
});
after(() => {
  hooks.deregister();
  delete globalThis.Deno;
  delete globalThis.testBackupClient;
});
await import('../supabase/functions/export-full-backup/index.ts');
const exportBackup = handler;
await import('../supabase/functions/restore-full-backup-to-account/index.ts');
const restore = handler;
await import('../supabase/functions/restore-media-from-backup/index.ts');
const sandbox = handler;

async function requestRestore(file, fields = {}) {
  const body = new FormData();
  body.set('file', file);
  for (const [key, value] of Object.entries({ restore_mode: 'self', ...fields })) body.set(key, value);
  const response = await restore(new Request(url, { method: 'POST', headers: { Authorization: 'Bearer local-test', origin: secondaryOrigin }, body }));
  assert.equal(response.headers.get('access-control-allow-origin'), secondaryOrigin);
  const result = await response.json();
  assert.equal(locked, false);
  return { status: response.status, result };
}

async function fixture() {
  activeUser = owner;
  const response = await exportBackup(new Request(url, {
    method: 'POST', headers: { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ includeMedia: true }),
  }));
  assert.equal(response.status, 200);
  return new File([await response.arrayBuffer()], 'backup.zip');
}

const secondaryOrigin = 'https://preview.example.invalid';
for (const [name, fn] of Object.entries({ exportBackup, restore, sandbox })) {
  test(name + ' uses the requesting allowed origin on preflight and JSON errors', async () => {
    for (const origin of [secondaryOrigin, 'https://app.example.invalid']) {
      for (const [method, status] of [['OPTIONS', 200], ['POST', 401]]) {
        const response = await fn(new Request(url, { method, headers: { origin } }));
        assert.equal(response.status, status);
        assert.equal(response.headers.get('access-control-allow-origin'), origin);
        assert.equal(response.headers.get('vary'), 'Origin');
      }
    }
    const origin = 'https://blocked.example.invalid';
    const denied = await fn(new Request(url, { method: 'POST', headers: { origin } }));
    assert.equal(denied.status, 403);
    assert.notEqual(denied.headers.get('access-control-allow-origin'), origin);
    assert.notEqual(denied.headers.get('access-control-allow-origin'), '*');
  });
}

test('backup handlers require a signed-in caller', async () => {
  for (const fn of [exportBackup, restore, sandbox]) {
    const result = await fn(new Request(url, { method: 'POST' }));
    assert.equal(result.status, 401);
  }
});

test('seller permission is mandatory before reading backup input or running a privileged operation', async () => {
  const initial = writes.length;
  try {
    for (const response of [{data:false}, {data:true,error:{code:'failed'}}, {data:null}, {data:'true'}]) {
      permission = response;
      for (const fn of [exportBackup, restore, sandbox]) {
        const req = new Request(url, { method: 'POST', headers: { Authorization: 'Bearer local-test' }, body: 'unused' });
        const result = await fn(req);
        assert.equal(result.status, response.data === false ? 403 : 503);
        assert.equal(req.bodyUsed, false);
        assert.equal(locked, false);
        assert.equal(writes.length, initial);
      }
    }
  } finally { permission = { data: true }; }
});

test('export, preview, owner restore and replay use one account and one media write', async () => {
  const file = await fixture();
  const preview = await parseBackupZip(file);
  assert.equal(preview.media.files_count, 1);
  assert.equal(preview.media.manifest_parse_error, null);
  assert.equal(preview.metadata.exported_tables.profiles.row_count, 1);
  const archive = await JSZip.loadAsync(await file.arrayBuffer());
  const inventory = JSON.parse(await archive.file('json/inventory.json').async('string'));
  assert.deepEqual(inventory.map(row => row.user_id), [owner]);
  writes.length = 0;
  const first = await requestRestore(file);
  assert.equal(first.status, 200, JSON.stringify(first.result).slice(0, 350));
  assert.equal(first.result.ok, true);
  assert.equal(first.result.new_user_id, owner);
  assert.equal(writes.filter(w => w.table === 'storage').length, 1);
  const count = writes.length;
  const second = await requestRestore(file);
  assert.equal(second.result.replayed, true, JSON.stringify(second.result).slice(0, 350));
  assert.equal(writes.length, count);
  activeUser = other;
  const foreign = await requestRestore(file);
  assert.equal(foreign.status, 403);
  assert.equal(writes.length, count);
});

test('invalid archives and mismatched tables are rejected before any business writes', async () => {
  const file = await fixture();
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const metadata = JSON.parse(await zip.file('metadata.json').async('string'));
  writes.length = 0;
  const invalid = new File(['not a zip'], 'bad.zip');
  await assert.rejects(parseBackupZip(invalid), { code: 'ZIP_PARSE_FAILED' });
  assert.equal((await requestRestore(invalid)).status, 400);
  zip.file('json/inventory.json', '[]');
  const mismatch = new File([await zip.generateAsync({ type: 'uint8array' })], 'mismatch.zip');
  await assert.rejects(parseBackupZip(mismatch), { code: 'INVALID_TABLE' });
  assert.equal((await requestRestore(mismatch)).status, 400);
  metadata.exported_tables.inventory.source_table = 'unknown_table';
  zip.file('metadata.json', JSON.stringify(metadata));
  const unsupported = new File([await zip.generateAsync({ type: 'uint8array' })], 'unsupported.zip');
  assert.equal((await requestRestore(unsupported)).status, 400);
  assert.deepEqual(writes, []);
});

test('an incomplete media manifest cannot start a restore', async () => {
  const file = await fixture();
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  zip.remove('media');
  const incomplete = new File([await zip.generateAsync({ type: 'uint8array' })], 'incomplete.zip');
  writes.length = 0;
  assert((await parseBackupZip(incomplete)).media.manifest_parse_error);
  assert.equal((await requestRestore(incomplete)).status, 400);
  assert.deepEqual(writes, []);
});

test('disaster restore plans and remaps a backup into the target without deleting records', async () => {
  const file = await fixture();
  activeUser = other;
  writes.length = 0;
  const opts = { restore_mode: 'disaster' };
  const dry = await requestRestore(file, { ...opts, dry_run: 'true' });
  assert.equal(dry.status, 200, JSON.stringify(dry.result).slice(0, 350));
  assert.equal(dry.result.dry_run, true);
  assert(writes.every(write => write.table === 'restore_events'));
  const actual = await requestRestore(file, opts);
  assert.equal(actual.status, 200, JSON.stringify(actual.result).slice(0, 350));
  assert.equal(actual.result.dry_run, false);
  assert.equal(actual.result.new_user_id, other);
  assert.equal(writes.find(write => write.table === 'storage')?.key, other + '-photo.png');
  const profile = writes.find(write => write.table === 'profiles')?.added[0];
  assert.equal(profile?.id, other);
  assert(!('is_test_account' in profile));
  const item = writes.find(write => write.table === 'inventory')?.added[0];
  assert.equal(item?.user_id, other);
  assert.notEqual(item.id, archiveRows.inventory[0].id);
  const count = writes.length;
  const repeat = await requestRestore(file, opts);
  assert.equal(repeat.result.replayed, true);
  assert.equal(writes.length, count);
});

test('a non-empty target or damaged media stops disaster restore before deletion', async () => {
  const file = await fixture();
  activeUser = other;
  archiveRows.items = [{ id: 'existing-item', user_id: other }];
  writes.length = 0;
  const opts = { restore_mode: 'disaster', idempotency_key: 'fresh-request' };
  assert.equal((await requestRestore(file, opts)).status, 409);
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const original = JSON.parse(await zip.file('metadata.json').async('string'));
  const partial = structuredClone(original);
  delete partial.exported_tables.wallets;
  zip.file('metadata.json', JSON.stringify(partial));
  const missing = new File([await zip.generateAsync({ type: 'uint8array' })], 'partial.zip');
  const refused = await requestRestore(missing, { ...opts, force_wipe: 'true' });
  assert.equal(refused.status, 400);
  assert.match(refused.result.error, /teras tidak lengkap/);
  zip.file('metadata.json', JSON.stringify(original));
  const manifest = JSON.parse(await zip.file('media_manifest.json').async('string'));
  manifest.files[0].size += 1;
  zip.file('media_manifest.json', JSON.stringify(manifest));
  const damaged = new File([await zip.generateAsync({ type: 'uint8array' })], 'damaged.zip');
  const failed = await requestRestore(damaged, { ...opts, force_wipe: 'true' });
  assert.equal(failed.status, 400);
  assert.match(failed.result.error, /Semakan media gagal/);
  assert.deepEqual(writes, []);
  assert.deepEqual(archiveRows.items, [{ id: 'existing-item', user_id: other }]);
});

test('media sandbox checks snapshot ownership and separates upload paths by account', async () => {
  const file = await fixture();
  const body = new FormData();
  body.set('file', file);
  const send = () => sandbox(new Request(url, { method: 'POST', headers: { Authorization: 'Bearer local-test', origin: secondaryOrigin }, body }));
  writes.length = 0;
  activeUser = other;
  assert.equal((await send()).status, 403);
  assert.deepEqual(writes, []);
  activeUser = owner;
  const response = await send();
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result).slice(0, 250));
  assert.equal(result.uploaded_count, 1);
  assert(writes[0].key.startsWith('restore_sandbox/' + owner + '/'));
});
