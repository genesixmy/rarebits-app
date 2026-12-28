-- SAFETY-T1A
-- Team tournament mode foundation: competition mode + tournament-scoped team rosters.

ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS competition_mode TEXT;

UPDATE public.tournaments
SET competition_mode = 'individual'
WHERE competition_mode IS NULL OR btrim(competition_mode) = '';

ALTER TABLE public.tournaments
  ALTER COLUMN competition_mode SET DEFAULT 'individual';

ALTER TABLE public.tournaments
  ALTER COLUMN competition_mode SET NOT NULL;

ALTER TABLE public.tournaments
  DROP CONSTRAINT IF EXISTS tournaments_competition_mode_allowed;

ALTER TABLE public.tournaments
  ADD CONSTRAINT tournaments_competition_mode_allowed
  CHECK (competition_mode IN ('individual', 'team'));

CREATE INDEX IF NOT EXISTS idx_tournaments_user_competition_mode
  ON public.tournaments (user_id, competition_mode);

CREATE TABLE IF NOT EXISTS public.tournament_teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  team_name TEXT NOT NULL,
  seed_number INTEGER NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_teams_name_not_blank CHECK (char_length(btrim(team_name)) > 0),
  CONSTRAINT tournament_teams_seed_positive CHECK (seed_number IS NULL OR seed_number > 0),
  CONSTRAINT tournament_teams_status_allowed CHECK (status IN ('draft', 'ready'))
);

CREATE TABLE IF NOT EXISTS public.tournament_team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  profile_id UUID NOT NULL REFERENCES public.participant_profiles(id) ON DELETE RESTRICT,
  member_order INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_team_members_order_range CHECK (member_order BETWEEN 1 AND 5),
  CONSTRAINT tournament_team_members_unique_order UNIQUE (team_id, member_order),
  CONSTRAINT tournament_team_members_unique_profile_per_team UNIQUE (team_id, profile_id),
  CONSTRAINT tournament_team_members_unique_profile_per_tournament UNIQUE (tournament_id, profile_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_teams_tournament_team_name_unique
  ON public.tournament_teams (tournament_id, lower(btrim(team_name)));

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_teams_tournament_seed_unique
  ON public.tournament_teams (tournament_id, seed_number)
  WHERE seed_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tournament_teams_tournament_status
  ON public.tournament_teams (tournament_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_team_members_team_order
  ON public.tournament_team_members (team_id, member_order);

CREATE INDEX IF NOT EXISTS idx_tournament_team_members_tournament_profile
  ON public.tournament_team_members (tournament_id, profile_id);

CREATE OR REPLACE FUNCTION public.set_tournament_teams_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_tournament_team_members_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tournament_teams_updated_at ON public.tournament_teams;
CREATE TRIGGER trg_tournament_teams_updated_at
BEFORE UPDATE ON public.tournament_teams
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_teams_updated_at();

DROP TRIGGER IF EXISTS trg_tournament_team_members_updated_at ON public.tournament_team_members;
CREATE TRIGGER trg_tournament_team_members_updated_at
BEFORE UPDATE ON public.tournament_team_members
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_team_members_updated_at();

ALTER TABLE public.tournament_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_team_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tournament_teams_owner_select ON public.tournament_teams;
CREATE POLICY tournament_teams_owner_select
  ON public.tournament_teams
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_teams_owner_insert ON public.tournament_teams;
CREATE POLICY tournament_teams_owner_insert
  ON public.tournament_teams
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_teams_owner_update ON public.tournament_teams;
CREATE POLICY tournament_teams_owner_update
  ON public.tournament_teams
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_teams_owner_delete ON public.tournament_teams;
CREATE POLICY tournament_teams_owner_delete
  ON public.tournament_teams
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_members_owner_select ON public.tournament_team_members;
CREATE POLICY tournament_team_members_owner_select
  ON public.tournament_team_members
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_members_owner_insert ON public.tournament_team_members;
CREATE POLICY tournament_team_members_owner_insert
  ON public.tournament_team_members
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_members_owner_update ON public.tournament_team_members;
CREATE POLICY tournament_team_members_owner_update
  ON public.tournament_team_members
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_members_owner_delete ON public.tournament_team_members;
CREATE POLICY tournament_team_members_owner_delete
  ON public.tournament_team_members
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_teams TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_team_members TO authenticated;

DROP FUNCTION IF EXISTS public.create_tournament_team(UUID, TEXT, INTEGER, UUID[]);

CREATE OR REPLACE FUNCTION public.create_tournament_team(
  p_tournament_id UUID,
  p_team_name TEXT,
  p_seed_number INTEGER DEFAULT NULL,
  p_profile_ids UUID[] DEFAULT ARRAY[]::UUID[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_tournament public.tournaments%ROWTYPE;
  v_team_name TEXT := regexp_replace(btrim(COALESCE(p_team_name, '')), '\s+', ' ', 'g');
  v_seed_number INTEGER := p_seed_number;
  v_profile_ids UUID[];
  v_profile_count INTEGER := 0;
  v_team_count INTEGER := 0;
  v_team_id UUID;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT t.*
  INTO v_tournament
  FROM public.tournaments t
  WHERE t.id = p_tournament_id
    AND t.user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament tidak ditemui.';
  END IF;

  IF COALESCE(v_tournament.competition_mode, 'individual') <> 'team' THEN
    RAISE EXCEPTION 'Tournament ini bukan tournament team.';
  END IF;

  IF v_team_name = '' THEN
    RAISE EXCEPTION 'Nama team wajib diisi.';
  END IF;

  IF v_seed_number IS NOT NULL AND v_seed_number < 1 THEN
    RAISE EXCEPTION 'Seed team mesti nombor positif.';
  END IF;

  SELECT COALESCE(array_agg(profile_id ORDER BY first_ord), ARRAY[]::UUID[])
  INTO v_profile_ids
  FROM (
    SELECT input.profile_id, MIN(input.ord) AS first_ord
    FROM unnest(COALESCE(p_profile_ids, ARRAY[]::UUID[])) WITH ORDINALITY AS input(profile_id, ord)
    WHERE input.profile_id IS NOT NULL
    GROUP BY input.profile_id
  ) deduped;

  IF COALESCE(array_length(v_profile_ids, 1), 0) <> 5 THEN
    RAISE EXCEPTION 'Setiap team mesti mempunyai tepat 5 pemain aktif.';
  END IF;

  SELECT COUNT(*)
  INTO v_profile_count
  FROM public.participant_profiles pp
  WHERE pp.user_id = v_user_id
    AND pp.id = ANY(v_profile_ids);

  IF v_profile_count <> 5 THEN
    RAISE EXCEPTION 'Semua ahli roster mesti datang daripada registry pemain anda.';
  END IF;

  SELECT COUNT(*)
  INTO v_team_count
  FROM public.tournament_teams tt
  WHERE tt.tournament_id = p_tournament_id
    AND tt.user_id = v_user_id;

  IF v_team_count >= v_tournament.max_players THEN
    RAISE EXCEPTION 'Max teams sudah dicapai untuk tournament ini.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.tournament_teams tt
    WHERE tt.tournament_id = p_tournament_id
      AND tt.user_id = v_user_id
      AND lower(btrim(tt.team_name)) = lower(v_team_name)
  ) THEN
    RAISE EXCEPTION 'Nama team ini sudah digunakan dalam tournament ini.';
  END IF;

  IF v_seed_number IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.tournament_teams tt
    WHERE tt.tournament_id = p_tournament_id
      AND tt.user_id = v_user_id
      AND tt.seed_number = v_seed_number
  ) THEN
    RAISE EXCEPTION 'Seed team ini sudah digunakan dalam tournament ini.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.tournament_team_members tm
    WHERE tm.tournament_id = p_tournament_id
      AND tm.user_id = v_user_id
      AND tm.profile_id = ANY(v_profile_ids)
  ) THEN
    RAISE EXCEPTION 'Ada pemain yang sudah digunakan dalam team lain untuk tournament ini.';
  END IF;

  INSERT INTO public.tournament_teams (
    tournament_id,
    user_id,
    team_name,
    seed_number,
    status
  )
  VALUES (
    p_tournament_id,
    v_user_id,
    v_team_name,
    v_seed_number,
    'ready'
  )
  RETURNING id INTO v_team_id;

  INSERT INTO public.tournament_team_members (
    tournament_id,
    team_id,
    user_id,
    profile_id,
    member_order
  )
  SELECT
    p_tournament_id,
    v_team_id,
    v_user_id,
    roster.profile_id,
    roster.member_order
  FROM unnest(v_profile_ids) WITH ORDINALITY AS roster(profile_id, member_order);

  RETURN v_team_id;
END;
$$;

DROP FUNCTION IF EXISTS public.update_tournament_team(UUID, TEXT, INTEGER, UUID[]);

CREATE OR REPLACE FUNCTION public.update_tournament_team(
  p_team_id UUID,
  p_team_name TEXT,
  p_seed_number INTEGER DEFAULT NULL,
  p_profile_ids UUID[] DEFAULT ARRAY[]::UUID[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_team public.tournament_teams%ROWTYPE;
  v_tournament public.tournaments%ROWTYPE;
  v_team_name TEXT := regexp_replace(btrim(COALESCE(p_team_name, '')), '\s+', ' ', 'g');
  v_seed_number INTEGER := p_seed_number;
  v_profile_ids UUID[];
  v_profile_count INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT tt.*
  INTO v_team
  FROM public.tournament_teams tt
  WHERE tt.id = p_team_id
    AND tt.user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team tidak ditemui.';
  END IF;

  SELECT t.*
  INTO v_tournament
  FROM public.tournaments t
  WHERE t.id = v_team.tournament_id
    AND t.user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament tidak ditemui.';
  END IF;

  IF COALESCE(v_tournament.competition_mode, 'individual') <> 'team' THEN
    RAISE EXCEPTION 'Tournament ini bukan tournament team.';
  END IF;

  IF v_team_name = '' THEN
    RAISE EXCEPTION 'Nama team wajib diisi.';
  END IF;

  IF v_seed_number IS NOT NULL AND v_seed_number < 1 THEN
    RAISE EXCEPTION 'Seed team mesti nombor positif.';
  END IF;

  SELECT COALESCE(array_agg(profile_id ORDER BY first_ord), ARRAY[]::UUID[])
  INTO v_profile_ids
  FROM (
    SELECT input.profile_id, MIN(input.ord) AS first_ord
    FROM unnest(COALESCE(p_profile_ids, ARRAY[]::UUID[])) WITH ORDINALITY AS input(profile_id, ord)
    WHERE input.profile_id IS NOT NULL
    GROUP BY input.profile_id
  ) deduped;

  IF COALESCE(array_length(v_profile_ids, 1), 0) <> 5 THEN
    RAISE EXCEPTION 'Setiap team mesti mempunyai tepat 5 pemain aktif.';
  END IF;

  SELECT COUNT(*)
  INTO v_profile_count
  FROM public.participant_profiles pp
  WHERE pp.user_id = v_user_id
    AND pp.id = ANY(v_profile_ids);

  IF v_profile_count <> 5 THEN
    RAISE EXCEPTION 'Semua ahli roster mesti datang daripada registry pemain anda.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.tournament_teams tt
    WHERE tt.tournament_id = v_team.tournament_id
      AND tt.user_id = v_user_id
      AND tt.id <> p_team_id
      AND lower(btrim(tt.team_name)) = lower(v_team_name)
  ) THEN
    RAISE EXCEPTION 'Nama team ini sudah digunakan dalam tournament ini.';
  END IF;

  IF v_seed_number IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.tournament_teams tt
    WHERE tt.tournament_id = v_team.tournament_id
      AND tt.user_id = v_user_id
      AND tt.id <> p_team_id
      AND tt.seed_number = v_seed_number
  ) THEN
    RAISE EXCEPTION 'Seed team ini sudah digunakan dalam tournament ini.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.tournament_team_members tm
    WHERE tm.tournament_id = v_team.tournament_id
      AND tm.user_id = v_user_id
      AND tm.team_id <> p_team_id
      AND tm.profile_id = ANY(v_profile_ids)
  ) THEN
    RAISE EXCEPTION 'Ada pemain yang sudah digunakan dalam team lain untuk tournament ini.';
  END IF;

  UPDATE public.tournament_teams
  SET
    team_name = v_team_name,
    seed_number = v_seed_number,
    status = 'ready'
  WHERE id = p_team_id
    AND user_id = v_user_id;

  DELETE FROM public.tournament_team_members
  WHERE team_id = p_team_id
    AND user_id = v_user_id;

  INSERT INTO public.tournament_team_members (
    tournament_id,
    team_id,
    user_id,
    profile_id,
    member_order
  )
  SELECT
    v_team.tournament_id,
    p_team_id,
    v_user_id,
    roster.profile_id,
    roster.member_order
  FROM unnest(v_profile_ids) WITH ORDINALITY AS roster(profile_id, member_order);

  RETURN p_team_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_tournament_team(UUID, TEXT, INTEGER, UUID[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_tournament_team(UUID, TEXT, INTEGER, UUID[]) TO authenticated;
