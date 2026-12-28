-- SAFETY-P1
-- Plugin-owned participant profile registry for IGN autofill and repeat-player lookup.

CREATE OR REPLACE FUNCTION public.normalize_tournament_ign(p_value TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT NULLIF(
    regexp_replace(lower(btrim(COALESCE(p_value, ''))), '\s+', ' ', 'g'),
    ''
  );
$$;

CREATE TABLE IF NOT EXISTS public.participant_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ign TEXT NOT NULL,
  ign_normalized TEXT NOT NULL,
  last_joined_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT participant_profiles_ign_not_blank CHECK (char_length(btrim(ign)) > 0),
  CONSTRAINT participant_profiles_ign_normalized_not_blank CHECK (char_length(btrim(ign_normalized)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_participant_profiles_user_ign_unique
  ON public.participant_profiles (user_id, ign_normalized);

CREATE INDEX IF NOT EXISTS idx_participant_profiles_user_last_joined
  ON public.participant_profiles (user_id, last_joined_at DESC NULLS LAST, created_at DESC);

CREATE OR REPLACE FUNCTION public.set_participant_profiles_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  NEW.ign = btrim(COALESCE(NEW.ign, ''));
  NEW.ign_normalized = public.normalize_tournament_ign(NEW.ign);

  IF NEW.ign_normalized IS NULL THEN
    RAISE EXCEPTION 'IGN is required.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_participant_profiles_updated_at ON public.participant_profiles;
CREATE TRIGGER trg_participant_profiles_updated_at
BEFORE INSERT OR UPDATE ON public.participant_profiles
FOR EACH ROW
EXECUTE FUNCTION public.set_participant_profiles_updated_at();

ALTER TABLE public.participant_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS participant_profiles_owner_select ON public.participant_profiles;
CREATE POLICY participant_profiles_owner_select
  ON public.participant_profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS participant_profiles_owner_insert ON public.participant_profiles;
CREATE POLICY participant_profiles_owner_insert
  ON public.participant_profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS participant_profiles_owner_update ON public.participant_profiles;
CREATE POLICY participant_profiles_owner_update
  ON public.participant_profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS participant_profiles_owner_delete ON public.participant_profiles;
CREATE POLICY participant_profiles_owner_delete
  ON public.participant_profiles
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.participant_profiles TO authenticated;

ALTER TABLE public.tournament_participants
  ADD COLUMN IF NOT EXISTS profile_id UUID NULL REFERENCES public.participant_profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_tournament_participants_profile_lookup
  ON public.tournament_participants (user_id, tournament_id, profile_id);

WITH historical_entries AS (
  SELECT
    tp.user_id,
    btrim(tp.display_name) AS ign,
    public.normalize_tournament_ign(tp.display_name) AS ign_normalized,
    COALESCE(t.event_date, tp.created_at) AS activity_at,
    tp.created_at
  FROM public.tournament_participants tp
  LEFT JOIN public.tournaments t
    ON t.id = tp.tournament_id
  WHERE public.normalize_tournament_ign(tp.display_name) IS NOT NULL
),
latest_ign_label AS (
  SELECT DISTINCT ON (user_id, ign_normalized)
    user_id,
    ign_normalized,
    ign
  FROM historical_entries
  ORDER BY user_id, ign_normalized, activity_at DESC, created_at DESC
),
profile_seed AS (
  SELECT
    he.user_id,
    lil.ign,
    he.ign_normalized,
    MAX(he.activity_at) AS last_joined_at,
    MIN(he.created_at) AS created_at
  FROM historical_entries he
  INNER JOIN latest_ign_label lil
    ON lil.user_id = he.user_id
   AND lil.ign_normalized = he.ign_normalized
  GROUP BY he.user_id, lil.ign, he.ign_normalized
)
INSERT INTO public.participant_profiles (
  user_id,
  ign,
  ign_normalized,
  last_joined_at,
  created_at,
  updated_at
)
SELECT
  ps.user_id,
  ps.ign,
  ps.ign_normalized,
  ps.last_joined_at,
  ps.created_at,
  NOW()
FROM profile_seed ps
ON CONFLICT (user_id, ign_normalized) DO UPDATE
SET
  ign = EXCLUDED.ign,
  last_joined_at = GREATEST(
    COALESCE(public.participant_profiles.last_joined_at, '-infinity'::timestamptz),
    COALESCE(EXCLUDED.last_joined_at, '-infinity'::timestamptz)
  ),
  updated_at = NOW();

UPDATE public.tournament_participants tp
SET profile_id = pp.id
FROM public.participant_profiles pp
WHERE tp.profile_id IS NULL
  AND pp.user_id = tp.user_id
  AND pp.ign_normalized = public.normalize_tournament_ign(tp.display_name);
