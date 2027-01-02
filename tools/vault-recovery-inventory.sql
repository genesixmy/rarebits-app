-- Staging only. Private input to the offline drill after migration 127.
-- Capture this single JSON result directly into private operator memory.
-- Never print or commit the result. Append sha256 to each object after download.
SELECT row_to_json(snapshot) AS inventory FROM (
select
 (select json_agg(row_to_json(a) order by a.id) from (
   select id, email_confirmed_at, is_anonymous, banned_until, deleted_at,
     raw_user_meta_data->'rarebit_plugin_vault' as plugin
   from auth.users) a) as users,
 (select json_agg(row_to_json(i) order by i.user_id,i.provider) from (
   select d.user_id,d.provider,coalesce((d.identity_data->'email_verified'='true'::jsonb and
     lower(btrim(d.identity_data->>'email'))=lower(btrim(u.email))),false) as verified
   from auth.identities d join auth.users u on u.id=d.user_id) i) as identities,
 (select json_agg(row_to_json(b) order by b.id) from (select id,public from storage.buckets) b) as buckets,
 (select json_agg(row_to_json(m) order by m.id) from (
   select id,bucket_id,name,owner_id,version,jsonb_build_object('mimetype',metadata->>'mimetype','size',(metadata->>'size')::bigint,'eTag',metadata->>'eTag') as metadata
   from storage.objects) m) as objects,
 (select count(*) from rarebits_internal.vault_orders) as orders,
 (select count(*) from rarebits_internal.vault_events) as events,
 (select count(*) from rarebits_internal.vault_stores) as stores,
 (select count(*) from rarebits_internal.vault_buyers) as buyers,
 (select count(*) from rarebits_internal.sellers where disabled_at is null) as sellers,
 (select count(*) from rarebits_internal.vault_checkout_holds) as holds
) snapshot;
