-- Operational step on the verified staging project, in the same transaction as 103.
CREATE EXTENSION IF NOT EXISTS pg_cron;
DO $$
BEGIN
  IF EXISTS (SELECT FROM cron.job WHERE jobname='rarebits-vault-expiry-v1')
    THEN RAISE EXCEPTION 'Vault expiry job already exists'; END IF;
  PERFORM cron.schedule('rarebits-vault-expiry-v1','* * * * *',
    'SELECT rarebits_internal.expire_checkouts()');
END $$;
