-- Read-only recovery checks for the staging project after migration 127.
-- Aggregate counts only. An absent Storage owner must never be inferred from a URL.
WITH refs(bucket, path, account) AS (
  SELECT 'wallet_receipts',receipt_path,user_id FROM public.transactions
  UNION SELECT 'avatars',split_part(avatar_url,'/avatars/',2),id FROM public.profiles
    WHERE avatar_url LIKE '%/avatars/%'
  UNION SELECT 'item_images',split_part(m.url,'/item_images/',2),i.user_id
    FROM public.item_media m JOIN public.items i ON i.id=m.item_id WHERE m.url LIKE '%/item_images/%'
  UNION SELECT 'item_images',split_part(image_url,'/item_images/',2),user_id
    FROM public.items WHERE image_url LIKE '%/item_images/%'
  UNION SELECT 'item_images',split_part(img,'/item_images/',2),user_id
    FROM public.product_groups CROSS JOIN LATERAL unnest(image_urls) img WHERE img LIKE '%/item_images/%'
), linked AS (
  SELECT r.bucket,o.name,r.account,o.owner_id FROM refs r
  LEFT JOIN storage.objects o ON o.bucket_id=r.bucket AND o.name=r.path
  WHERE nullif(r.path,'') IS NOT NULL
), shops AS (
  SELECT l.id,l.store_id,l.user_id,l.media_approval,v.approved_content_hash,v.content_hash,v.content
  FROM rarebits_internal.vault_listings l JOIN rarebits_internal.vault_stores s ON s.id=l.store_id
  LEFT JOIN rarebits_internal.vault_selection v ON v.id=l.id
  WHERE l.published AND s.state='active'
), buyers AS (
  SELECT b.id,u.id AS subject,s.user_id AS seller,c.user_id AS client_owner,
    EXISTS (SELECT FROM auth.identities i WHERE i.user_id=u.id) AS has_identity
  FROM rarebits_internal.vault_buyers b
  LEFT JOIN auth.users u ON u.id::text=b.subject
  LEFT JOIN rarebits_internal.vault_stores s ON s.public_id=b.shop
  LEFT JOIN public.clients c ON c.id=b.client_id
)
SELECT
  (SELECT count(*) FROM buyers WHERE subject IS NULL OR NOT has_identity OR seller IS DISTINCT FROM client_owner) AS buyer_mismatch,
  (SELECT count(*) FROM rarebits_internal.vault_orders o WHERE o.buyer_id IS NOT NULL AND NOT EXISTS
    (SELECT FROM rarebits_internal.vault_buyers b WHERE b.id=o.buyer_id AND b.shop=o.shop)) AS order_mismatch,
  (SELECT count(*) FROM rarebits_internal.vault_stores s WHERE NOT EXISTS
    (SELECT FROM rarebits_internal.sellers a JOIN auth.users u ON a.user_id=u.id
     WHERE a.user_id=s.user_id AND a.disabled_at IS NULL)) AS seller_mismatch,
  (SELECT count(*) FROM storage.objects WHERE owner_id IS NULL) AS no_owner,
  (SELECT count(*) FROM linked WHERE name IS NULL) AS missing_links,
  (SELECT count(*) FROM linked WHERE name IS NOT NULL AND owner_id IS NULL) AS ownerless_links,
  (SELECT count(*) FROM linked l JOIN rarebits_internal.sellers a ON a.user_id=l.account
    WHERE l.name IS NOT NULL AND l.owner_id IS NULL AND a.disabled_at IS NULL) AS active_ownerless_links,
  (SELECT count(*) FROM linked WHERE owner_id IS NOT NULL AND owner_id IS DISTINCT FROM account::text) AS foreign_links,
  (SELECT count(*) FROM storage.buckets WHERE id='wallet_receipts' AND NOT public) AS private_receipt_bucket,
  (SELECT count(*) FROM shops) AS active_listings,
  (SELECT count(*) FROM shops WHERE approved_content_hash IS NULL OR approved_content_hash<>content_hash) AS stale_listings,
  (SELECT count(*) FROM shops WHERE media_approval IS NOT NULL AND
    (content->>'include_media')::boolean IS DISTINCT FROM true) AS stale_galleries;
