import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { owner, other } from './fixture.mjs';

// Disposable cluster after 105. The full Auth/session policy is covered in seller-access.mjs.
// Here both fixture sellers are already approved so we can exercise real PostgreSQL locks.
export async function addressRaces({ sql, overlap, auth }) {
  const second = "SET ROLE authenticated; SET request.jwt.claim.sub='" + other + "';";
  sql(`CREATE FUNCTION public.seller_session_v1() RETURNS boolean LANGUAGE sql STABLE AS
    $$ SELECT auth.uid() IN ('${owner}'::uuid,'${other}'::uuid) $$;
    INSERT INTO rarebits_internal.vault_stores(user_id) VALUES ('${other}');`);
  const migration=readFileSync(new URL('../../supabase/migrations/20270101000121_vault_addresses.sql',import.meta.url),'utf8')
    + '\n' + readFileSync(new URL('../../supabase/migrations/20270101000122_vault_host_resolution.sql',import.meta.url),'utf8');
  sql('BEGIN;'+migration+'\nROLLBACK;');
  assert.equal(sql("SELECT to_regclass('rarebits_internal.vault_domains') IS NULL"),'t');
  sql('BEGIN;'+migration+'\nCOMMIT;');
  assert.equal(sql('SELECT count(*) FROM rarebits_internal.vault_store_addresses'),'0');
  sql("INSERT INTO rarebits_internal.vault_address_settings(suffix) VALUES('shop.test')");
  const write = (action, revision, value) =>
    `DO $$ BEGIN PERFORM vault_addresses_v1('${action}',${revision},'${value}'); END $$;`;
  const list = seller => JSON.parse(sql(seller+'SELECT vault_addresses_v1();'));
  await overlap(auth+write('reserve',0,'Vault'),[[second+write('reserve',0,'VAULT'),/Address unavailable/]]);
  assert.equal(list(auth).slug,'vault');
  assert.equal(list(second).revision,0);
  assert.deepEqual(list(second).domains,[]);
  sql(second+write('reserve',0,'kedai-ali'));
  await overlap(second+write('add',1,'koleksi.test'),[[auth+write('add',1,'Koleksi.Test'),/Address unavailable/]]);
  assert.equal(list(auth).revision,1);
  assert.equal(list(second).revision,2);
  await overlap(auth+write('add',1,'first.test'),[[auth+write('add',1,'second.test'),/Stale address revision/]]);
  assert.deepEqual(list(auth).domains.map(d=>d.hostname),['vault.shop.test','first.test']);
  assert.equal(sql('SELECT count(*) FROM rarebits_internal.vault_domain_challenges'),'2');
  assert.equal(sql('SELECT count(*) FROM rarebits_internal.vault_address_events'),'4');
  sql("UPDATE rarebits_internal.vault_stores SET state='active'; UPDATE rarebits_internal.vault_domains SET state='active',verified_at=now(),tls_ready_at=now() WHERE kind='platform'");
  const resolved=JSON.parse(sql("SET ROLE service_role; SELECT vault_resolve_host_v1('vault.shop.test')"));
  assert.equal(resolved.public_id,sql("SELECT public_id FROM rarebits_internal.vault_stores WHERE user_id='"+owner+"'"));
  assert.equal(resolved.primary_host,'vault.shop.test');
  assert.equal(sql("SELECT vault_resolve_host_v1('first.test') IS NULL"),'t');
  console.log('PASS address rollback, concurrent slug and hostname claims, stale seller tab');
}
