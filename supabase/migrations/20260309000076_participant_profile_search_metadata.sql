-- SAFETY-P1 extension
-- Add optional participant profile metadata to support search by IGN, name, and phone.

CREATE OR REPLACE FUNCTION public.normalize_tournament_phone(p_value TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT NULLIF(
    regexp_replace(COALESCE(p_value, ''), '\D+', '', 'g'),
    ''
  );
$$;

ALTER TABLE public.participant_profiles
  ADD COLUMN IF NOT EXISTS full_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS phone_number TEXT NULL,
  ADD COLUMN IF NOT EXISTS phone_number_normalized TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_participant_profiles_user_phone_lookup
  ON public.participant_profiles (user_id, phone_number_normalized);

CREATE OR REPLACE FUNCTION public.set_participant_profiles_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  NEW.ign = btrim(COALESCE(NEW.ign, ''));
  NEW.ign_normalized = public.normalize_tournament_ign(NEW.ign);
  NEW.full_name = NULLIF(btrim(COALESCE(NEW.full_name, '')), '');
  NEW.phone_number = NULLIF(btrim(COALESCE(NEW.phone_number, '')), '');
  NEW.phone_number_normalized = public.normalize_tournament_phone(NEW.phone_number);

  IF NEW.ign_normalized IS NULL THEN
    RAISE EXCEPTION 'IGN is required.';
  END IF;

  RETURN NEW;
END;
$$;

UPDATE public.participant_profiles
SET
  full_name = NULLIF(btrim(COALESCE(full_name, '')), ''),
  phone_number = NULLIF(btrim(COALESCE(phone_number, '')), ''),
  phone_number_normalized = public.normalize_tournament_phone(phone_number),
  updated_at = NOW();

WITH latest_phone_by_profile AS (
  SELECT DISTINCT ON (tp.profile_id)
    tp.profile_id,
    NULLIF(btrim(COALESCE(tp.phone_number, '')), '') AS phone_number
  FROM public.tournament_participants tp
  LEFT JOIN public.tournaments t
    ON t.id = tp.tournament_id
  WHERE tp.profile_id IS NOT NULL
    AND NULLIF(btrim(COALESCE(tp.phone_number, '')), '') IS NOT NULL
  ORDER BY tp.profile_id, COALESCE(t.event_date, tp.created_at) DESC, tp.created_at DESC
)
UPDATE public.participant_profiles pp
SET
  phone_number = lpp.phone_number,
  phone_number_normalized = public.normalize_tournament_phone(lpp.phone_number),
  updated_at = NOW()
FROM latest_phone_by_profile lpp
WHERE pp.id = lpp.profile_id
  AND pp.phone_number IS NULL;
