import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Called last in the disposable PostgreSQL cluster. Existing sale RM25, wallet RM125.
export async function orderRaces({ sql, overlap, auth, item }) {
  sql(readFileSync(new URL('../../supabase/migrations/20261229000104_vault_orders.sql', import.meta.url), 'utf8'));
  sql(`CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
    $$ SELECT current_setting('role') $$;`);
  sql(auth + ` UPDATE items SET quantity=1,status='tersedia' WHERE id='${item}';`);
  const [shop,variant]=sql(`SELECT s.public_id,l.id FROM rarebits_internal.vault_stores s
    JOIN rarebits_internal.vault_listings l ON s.id=l.store_id WHERE l.item_id='${item}'`).split('|');
  const request='60000000-0000-4000-8000-000000000009';
  const service='SET ROLE service_role; ';
  const params=`'${shop}','${request}'`;
  sql(service+`SELECT public.vault_checkout_v1('reserve',${params},
    '[{"variant_id":"${variant}","qty":1,"price_sen":3100}]');`);
  const order=JSON.parse(sql(service+`SELECT public.vault_order_v1(${params},'create','{"method":"pickup","shipping_sen":0}');`));
  const details={session_id:'cs_test_Race1',currency:'MYR',amount_sen:3100,order_id:order.order_id};
  sql(service+`SELECT public.vault_order_v1(${params},'bind','${JSON.stringify({...details,expires_at:order.session_deadline})}');`);
  const event=(id,data)=>service+`DO $$ BEGIN PERFORM public.vault_event_v1('evt_${id}','${JSON.stringify(data)}'); END $$;`;
  const payment={...details,kind:'paid',payment_id:'pi_Race1'};
  const refund={kind:'refund',payment_id:'pi_Race1',refund_id:'re_Race1',amount_sen:3100,currency:'MYR'};
  const state=()=>sql(`SELECT (SELECT balance::int FROM wallets),(SELECT quantity FROM items WHERE id='${item}'),
    (SELECT count(*) FROM transactions WHERE type='sale'),(SELECT count(*) FROM invoice_refunds),
    (SELECT count(*) FROM rarebits_internal.vault_checkout_holds)`);
  await overlap(event('pay',payment),[[event('pay',payment)],[event('alias',payment)]]);
  assert.equal(state(),'156|0|2|0|0');
  await overlap(event('refund',refund),[[event('refund',refund)],[event('second',refund)]]);
  assert.equal(state(),'125|0|2|1|0');
  console.log('PASS competing Vault payment and refund events post once each');
}

// Serialize two new website registrations and two claims for one invitation.
export async function buyerRaces({ sql, overlap, auth }) {
  sql(readFileSync(new URL('../../supabase/migrations/20261229000105_vault_buyers.sql', import.meta.url),'utf8'));
  const shop=sql('SELECT public_id FROM rarebits_internal.vault_stores');
  const run=(subject,expected,token=null)=>`SET ROLE service_role; DO $$ BEGIN
    IF public.vault_buyer_v1('${shop}','staging','${subject}','Example',
         '${token ? 'counter' : 'new'}@example.invalid',NULL,${token ? "'"+token+"'" : 'NULL'})->>'state'
       IS DISTINCT FROM '${expected}' THEN RAISE EXCEPTION 'unexpected buyer state'; END IF;
    END $$;`;
  await overlap(run('A','linked'),[[run('B','verification_required')],[run('A','linked')]]);
  assert.equal(sql("SELECT count(*) FROM clients WHERE email='new@example.invalid'"),'1');
  const client=sql(auth+"INSERT INTO clients(user_id,name,email) VALUES(auth.uid(),'Walk-in','counter@example.invalid') RETURNING id;");
  const token=sql(auth+`SELECT public.vault_invite_v1('${client}','issue','email','counter@example.invalid')->>'token';`);
  assert.match(token,/^[a-f0-9]{64}$/);
  await overlap(run('C','linked',token),[[run('D','linked',token),/Invitation unavailable/]]);
  assert.equal(sql("SELECT count(*) FROM rarebits_internal.vault_buyers"),'2');
  assert.equal(sql('SELECT count(*) FROM rarebits_internal.vault_invites'),'0');
  console.log('PASS concurrent registration and single-winner invitation claims');
}
