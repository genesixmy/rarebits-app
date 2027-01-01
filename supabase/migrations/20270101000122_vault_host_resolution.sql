-- 4I.3. Only the trusted backend may look up a canonical host.
-- One snapshot covers the requested address and the same shop's active primary.
CREATE FUNCTION public.vault_resolve_host_v1(p_host text)
RETURNS jsonb LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object(
    'public_id',s.public_id, 'hostname',d.hostname,
    'primary_host',dest.hostname, 'revision',a.revision
  )
  FROM rarebits_internal.vault_domains d
  JOIN rarebits_internal.vault_stores s ON s.id=d.store_id AND s.state='active'
  JOIN rarebits_internal.vault_store_addresses a ON a.store_id=s.id
  JOIN rarebits_internal.vault_address_settings cfg ON cfg.singleton
  JOIN rarebits_internal.vault_domains dest ON dest.store_id=s.id AND dest.state='active'
    AND (CASE WHEN a.primary_domain_id IS NULL THEN dest.kind='platform'
              ELSE dest.active_custom_id=a.primary_domain_id END)
  WHERE d.hostname=p_host AND d.state='active'
    AND d.valid_until>statement_timestamp() AND dest.valid_until>statement_timestamp()
    AND rarebits_internal.valid_vault_host(p_host)
    AND NOT EXISTS (
      SELECT FROM (VALUES (d.kind,d.hostname),(dest.kind,dest.hostname)) AS route(kind,host)
      WHERE CASE WHEN route.kind='platform' THEN route.host<>a.slug||'.'||cfg.suffix
                 ELSE route.host=cfg.suffix OR right(route.host,length(cfg.suffix)+1)='.'||cfg.suffix END
    )
$$;
REVOKE ALL ON FUNCTION public.vault_resolve_host_v1(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vault_resolve_host_v1(text) TO service_role;
NOTIFY pgrst, 'reload schema';
