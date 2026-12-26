import { loadEnv } from 'vite';
import { existsSync, readFileSync } from 'node:fs';

const mode = process.argv[2] || 'development';
const env = loadEnv(mode, process.cwd(), 'VITE_');
const fail = message => {
  console.error(message);
  process.exitCode = 1;
};

let url;
try {
  url = new URL(env.VITE_SUPABASE_URL);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    fail('Use HTTPS for a remote VITE_SUPABASE_URL.');
  }
} catch {
  fail('Missing or invalid VITE_SUPABASE_URL.');
}

const key = env.VITE_SUPABASE_ANON_KEY?.trim();
if (!key) fail('Missing VITE_SUPABASE_ANON_KEY.');
for (const [name, value] of Object.entries(env)) {
  if (/SERVICE_ROLE|DB_URL|SECRET_KEY/.test(name) || value.startsWith('sb_secret_')) {
    fail('Remove privileged configuration from the VITE_ environment.');
  }
}
if (key && !key.startsWith('sb_publishable_')) {
  try {
    // Inspect local configuration only. This does not verify a token signature.
    const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    if (payload.role !== 'anon') fail('Expected an anon key for the browser.');
    if (payload.exp && payload.exp * 1000 <= Date.now()) fail('The anon key has expired.');
    if (payload.ref && url?.hostname.endsWith('.supabase.co') &&
        url.hostname !== payload.ref + '.supabase.co') fail('Anon key and URL refer to different projects.');
  } catch {
    fail('Expected a Supabase publishable key or legacy anon JWT.');
  }
}

const link = 'supabase/.temp/project-ref';
if (mode === 'development' && url?.hostname.endsWith('.supabase.co') && existsSync(link)) {
  const ref = readFileSync(link, 'utf8').trim();
  if (url.hostname !== ref + '.supabase.co') fail('Development URL differs from the linked CLI project.');
}
if (!process.exitCode) console.log('Local environment checks passed (' + mode + ').');
