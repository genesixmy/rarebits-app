-- 4G.4D. Publications never point to the mutable draft. Only the local
-- staging server may resolve a publication by public store ID.
CREATE TABLE rarebits_internal.vault_websites (
  store_id uuid PRIMARY KEY REFERENCES rarebits_internal.vault_stores(id) ON DELETE CASCADE,
  version uuid NOT NULL DEFAULT gen_random_uuid(),
  revision integer NOT NULL,
  content jsonb NOT NULL,
  identity_fields jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE rarebits_internal.vault_websites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_websites FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.vault_publish_website_v1(
  p_owner uuid, p_action text DEFAULT 'status', p_version uuid DEFAULT NULL,
  p_revision integer DEFAULT NULL, p_identity jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  shop uuid;
  site rarebits_internal.vault_websites;
  draft rarebits_internal.vault_website_drafts;
  business public.invoice_settings;
  approved jsonb;
  logo text;
  options jsonb;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
  END IF;
  IF p_action='status' THEN
    SELECT id INTO shop FROM rarebits_internal.vault_stores WHERE user_id=actor;
  ELSIF p_action IN ('publish','withdraw') THEN
    SELECT id INTO shop FROM rarebits_internal.vault_stores WHERE user_id=actor FOR UPDATE;
  ELSE RAISE EXCEPTION 'VAULT_INVALID_ACTION';
  END IF;
  IF shop IS NULL THEN RAISE EXCEPTION 'VAULT_NO_STORE'; END IF;
  SELECT * INTO site FROM rarebits_internal.vault_websites WHERE store_id=shop;
  IF p_action<>'status' AND p_version IS DISTINCT FROM site.version THEN RAISE EXCEPTION 'VAULT_STALE'; END IF;
  IF p_action='withdraw' THEN
    DELETE FROM rarebits_internal.vault_websites WHERE store_id=shop;
    RETURN jsonb_build_object('version',NULL,'revision',NULL);
  ELSIF p_action='publish' THEN
    SELECT * INTO draft FROM rarebits_internal.vault_website_drafts WHERE store_id=shop;
    IF NOT FOUND OR p_revision IS DISTINCT FROM draft.revision THEN RAISE EXCEPTION 'VAULT_STALE'; END IF;
    SELECT * INTO business FROM public.invoice_settings WHERE user_id=actor FOR SHARE;
    IF (draft.content->>'logo')::boolean THEN
      SELECT business.logo_url INTO logo
      FROM rarebits_internal.vault_media_source cfg JOIN storage.objects o
        ON o.bucket_id='item_images' AND o.name=split_part(business.logo_url,'/item_images/',2)
      WHERE business.logo_url='https://'||cfg.project_ref||'.supabase.co/storage/v1/object/public/item_images/'||o.name
        AND o.owner_id=actor::text AND split_part(o.name,'/',1)=actor::text
        AND o.name ~* '^[0-9a-f-]{36}/business_logos/[a-z0-9_-]+[.](png|jpe?g)$'
        AND o.metadata->>'mimetype' IN ('image/png','image/jpeg');
    END IF;
    approved:=jsonb_build_object(
      'name',coalesce(nullif(btrim(draft.content->>'name'),''),btrim(business.company_name)),
      'logo',logo,
      'email',CASE WHEN (draft.content->>'email')::boolean THEN nullif(btrim(business.email),'') END,
      'phone',CASE WHEN (draft.content->>'phone')::boolean THEN nullif(btrim(business.phone),'') END,
      'address',CASE WHEN (draft.content->>'address')::boolean THEN nullif(btrim(business.address),'') END);
    IF approved IS DISTINCT FROM p_identity OR coalesce(approved->>'name','') !~ '[^[:space:]]'
      THEN RAISE EXCEPTION 'VAULT_PROFILE_CHANGED'; END IF;
    options:=public.vault_website_v1(actor)->'products';
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(draft.content->'featured') f
      WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(options) p WHERE p->'key'=f))
      THEN RAISE EXCEPTION 'VAULT_INVALID_FEATURED'; END IF;
    INSERT INTO rarebits_internal.vault_websites(store_id,revision,content,identity_fields)
      VALUES (shop,draft.revision,draft.content,approved)
      ON CONFLICT (store_id) DO UPDATE SET version=excluded.version,revision=excluded.revision,
        content=excluded.content,identity_fields=excluded.identity_fields,published_at=clock_timestamp()
      RETURNING * INTO site;
  END IF;
  RETURN jsonb_build_object('version',site.version,'revision',site.revision,'published_at',site.published_at);
END $$;
REVOKE ALL ON FUNCTION public.vault_publish_website_v1(uuid,text,uuid,integer,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_publish_website_v1(uuid,text,uuid,integer,jsonb) TO authenticated;

-- Resolve current public product IDs in the same order as the catalogue.
-- Hide changed contacts until re-approved. The server proxies owned logos.
CREATE FUNCTION public.vault_storefront_v1(p_store uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  shop rarebits_internal.vault_stores;
  site rarebits_internal.vault_websites;
  business public.invoice_settings;
  fields jsonb;
  selected jsonb;
  rates jsonb;
BEGIN
  SELECT * INTO shop FROM rarebits_internal.vault_stores WHERE public_id=p_store AND state='active';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO site FROM rarebits_internal.vault_websites WHERE store_id=shop.id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO business FROM public.invoice_settings WHERE user_id=shop.user_id;
  fields:=site.identity_fields;
  WITH eligible AS (
    SELECT coalesce('group-'||c.group_id,'single-'||c.item_id) AS key,c.id
    FROM rarebits_internal.vault_candidates c
    JOIN rarebits_internal.vault_listings l ON l.id=c.id AND l.published
    WHERE c.store_id=shop.id AND c.user_id=shop.user_id AND c.has_sku AND c.price_sen IS NOT NULL
      AND c.content_hash=l.approved_content_hash AND c.content->>'name' ~ '[^[:space:]]'
  ), products AS (
    SELECT DISTINCT ON (key) key,id FROM eligible ORDER BY key,id
  )
  SELECT coalesce(jsonb_agg(p.id ORDER BY f.ord),'[]') INTO selected
  FROM jsonb_array_elements_text(site.content->'featured') WITH ORDINALITY f(key,ord)
  JOIN products p USING(key);

  SELECT coalesce(jsonb_object_agg(z.key,jsonb_build_object(
    'sen',z.value->'rateSen','above',CASE WHEN business.shipping_policy->>'freeEnabled'='true'
      AND z.value->>'free'='true' THEN business.shipping_policy->'aboveSen' END)),'{}') INTO rates
  FROM jsonb_each(business.shipping_policy->'zones') z WHERE z.value->>'enabled'='true';
  RETURN jsonb_build_object(
    'name',fields->'name','tagline',site.content->'tagline',
    'logo',CASE WHEN fields->>'logo'=business.logo_url THEN fields->'logo' END,
    'email',CASE WHEN fields->>'email'=btrim(business.email) THEN fields->'email' END,
    'phone',CASE WHEN fields->>'phone'=btrim(business.phone) THEN fields->'phone' END,
    'address',CASE WHEN fields->>'address'=btrim(business.address) THEN fields->'address' END,
    'headline',site.content->'headline','description',site.content->'description','button',site.content->'button',
    'featured',selected,'faq',site.content->'faq',
    'policies',jsonb_build_object('delivery',site.content->'delivery','returns',site.content->'returns',
      'privacy',site.content->'privacy','terms',site.content->'terms'),
    'rates',rates,'pickup',coalesce(business.shipping_policy->>'pickup'='true',false));
END $$;
REVOKE ALL ON FUNCTION public.vault_storefront_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_storefront_v1(uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
