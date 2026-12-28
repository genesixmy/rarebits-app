import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
// Keep the optional test engine in the disposable working directory.
const localRequire = createRequire(resolve('package.json'));
const { PGlite } = localRequire('@electric-sql/pglite');
const { pgcrypto } = localRequire('@electric-sql/pglite/contrib/pgcrypto');

export const db = new PGlite({ extensions: { pgcrypto } });
export const owner = '10000000-0000-4000-8000-000000000001';
export const other = '10000000-0000-4000-8000-000000000002';

export async function initializeDatabase(options) {
  return installFixture(db, options);
}

export async function installFixture(db, { beforeSku = false } = {}) {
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
    CREATE SCHEMA extensions;
    CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    GRANT USAGE ON SCHEMA extensions TO authenticated;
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
  const profiles = new URL('../../supabase/migrations/20261227000090_private_profile_reads.sql', import.meta.url);
  await db.exec(readFileSync(profiles, 'utf8'));
  const rpcOwners = new URL('../../supabase/migrations/20261227000091_core_rpc_owner_checks.sql', import.meta.url);
  await db.exec(readFileSync(rpcOwners, 'utf8'));
  const invoiceNumbers = new URL('../../supabase/migrations/20261227000092_invoice_number_per_owner.sql', import.meta.url);
  await db.exec(readFileSync(invoiceNumbers, 'utf8'));
  const reservations = new URL('../../supabase/migrations/20261228000093_reservation_integrity.sql', import.meta.url);
  await db.exec(readFileSync(reservations, 'utf8'));
  const resale = new URL('../../supabase/migrations/20261228000094_block_resale_of_sold_inventory.sql', import.meta.url);
  await db.exec(readFileSync(resale, 'utf8'));
  if (!beforeSku) {
    const skus = new URL('../../supabase/migrations/20261228000095_inventory_skus.sql', import.meta.url);
    await db.exec(readFileSync(skus, 'utf8'));
    const groups = new URL('../../supabase/migrations/20261228000096_product_groups.sql', import.meta.url);
    await db.exec(readFileSync(groups, 'utf8'));
    const links = new URL('../../supabase/migrations/20261228000097_group_existing_items.sql', import.meta.url);
    await db.exec(readFileSync(links, 'utf8'));
  }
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
