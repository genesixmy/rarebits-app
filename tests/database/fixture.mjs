import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
// Keep the optional test engine in the disposable working directory.
const { PGlite } = createRequire(resolve('package.json'))('@electric-sql/pglite');

export const db = new PGlite();
export const owner = '10000000-0000-4000-8000-000000000001';
export const other = '10000000-0000-4000-8000-000000000002';

export async function initializeDatabase() {
  const schema = readFileSync('schema.sql', 'utf8')
    .replace(/^\\(un)?restrict .*$/gm, '')
    .replace('CREATE SCHEMA public;', '');
  assert.doesNotMatch(schema, /^(COPY |INSERT INTO |-- Data for Name:)/im, 'Use a schema-only dump');
  // Stand-ins for Supabase Auth and API grants. The actual policies and RPCs
  // come from the public schema. No network client or real users are involved.
  await db.exec(`
    CREATE ROLE authenticated;
    CREATE ROLE anon;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz, raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT current_setting('request.jwt.claim.sub', true)::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT 'authenticated'::text $$;
    INSERT INTO auth.users(id) VALUES ('${owner}'), ('${other}');
  `);
  await db.exec(schema);
  const migration = new URL('../../supabase/migrations/20261226000087_invoice_payment_integrity.sql', import.meta.url);
  await db.exec(readFileSync(migration, 'utf8'));
  const refundMigration = new URL('../../supabase/migrations/20261226000088_preserve_invoice_refund_type.sql', import.meta.url);
  await db.exec(readFileSync(refundMigration, 'utf8'));
  const malaysia = new URL('../../supabase/migrations/20261227000089_malaysia_invoice_dates.sql', import.meta.url);
  await db.exec(readFileSync(malaysia, 'utf8'));
  await db.exec(`
    RESET search_path;
    SET row_security = on;
    INSERT INTO public.profiles(id, username) VALUES ('${owner}', 'SmokeOwner'), ('${other}', 'SmokeOther');
    GRANT USAGE ON SCHEMA public, auth TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;
    SET ROLE authenticated;
    SET request.jwt.claim.sub = '${owner}';
  `);
}
