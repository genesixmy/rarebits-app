// SQL shared by the in-memory seller suite and the disposable PostgreSQL cluster.
import { readFileSync } from 'node:fs';
import { vaultOrderSchema } from './vault-fixture.mjs';

const migration = name => readFileSync(new URL('../../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');

export const beforeReview = [
  'RESET ROLE;', vaultOrderSchema,
  migration('20261229000106_shipping_policy'),
  migration('20261229000107_vault_website_drafts'),
  migration('20261229000108_vault_website_publication'),
  migration('20261230000109_vault_checkout_quotes'),
  `
    ALTER TABLE auth.users ADD COLUMN email_confirmed_at timestamptz DEFAULT now(),
      ADD COLUMN banned_until timestamptz, ADD COLUMN is_anonymous boolean DEFAULT false,
      ADD COLUMN deleted_at timestamptz;
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users(id), not_after timestamptz);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
      $$ SELECT current_setting('request.jwt.claims',true)::jsonb $$;
    CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.create_default_wallet_on_signup();
    CREATE TRIGGER on_auth_user_created_profile AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.create_profile_on_signup();
    UPDATE auth.users SET email=right(id::text,3)||'@example.invalid';
  `,
].join('\n');

export const sellerReview = migration('20261230000110_invite_only_sellers');

export const afterReview = [
  `
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT current_setting('role') $$;
    GRANT USAGE ON SCHEMA public,auth TO service_role;
    GRANT EXECUTE ON FUNCTION public.generate_invoice_number(uuid) TO service_role;
    GRANT USAGE ON SCHEMA storage TO authenticated,anon;
    GRANT ALL ON storage.objects TO authenticated,anon;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE POLICY legacy_image ON storage.objects FOR ALL TO authenticated,anon
      USING (owner_id=auth.uid()::text) WITH CHECK (owner_id=auth.uid()::text);
    GRANT USAGE ON SCHEMA public,auth TO anon;
  `,
  migration('20261230000111_seller_access'),
  'ALTER TABLE auth.sessions ADD COLUMN created_at timestamptz DEFAULT now();',
  migration('20261230000112_vault_buyer_identity'),
  migration('20261230000113_vault_buyer_email_methods'),
  migration('20261230000114_vault_checkout_order'),
  migration('20261230000115_vault_order_details'),
  migration('20261230000116_vault_test_payment'),
  migration('20261230000117_vault_stripe_events'),
  migration('20261230000118_vault_fulfillment'),
  'CREATE TABLE auth.identities(user_id uuid REFERENCES auth.users(id), provider text, identity_data jsonb);',
  migration('20261231000119_vault_google_identity'),
  migration('20261231000120_vault_buyer_approval'),
].join('\n');

export const domainSchema = [
  migration('20270101000121_vault_addresses'),
  migration('20270101000122_vault_host_resolution'),
  migration('20270101000123_vault_domain_checks'),
  migration('20270101000124_vault_demo_scope'),
  migration('20270101000125_vault_buyer_origins'),
  migration('20270102000126_vault_checkout_origins'),
  migration('20270102000127_invoice_number_lock'),
].join('\n');
