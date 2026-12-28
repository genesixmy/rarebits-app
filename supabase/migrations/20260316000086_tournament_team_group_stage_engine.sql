-- SAFETY-T1C
-- Team group-stage engine foundation: pools, assignments, round-robin matches, and safe handoff into team knockout.

CREATE TABLE IF NOT EXISTS public.tournament_team_group_pools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id UUID NOT NULL REFERENCES public.tournament_stages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pool_name TEXT NOT NULL,
  pool_order INTEGER NOT NULL,
  settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_team_group_pools_name_not_blank CHECK (char_length(btrim(pool_name)) > 0),
  CONSTRAINT tournament_team_group_pools_order_positive CHECK (pool_order > 0),
  CONSTRAINT tournament_team_group_pools_unique_order UNIQUE (user_id, stage_id, pool_order)
);

CREATE TABLE IF NOT EXISTS public.tournament_team_group_pool_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id UUID NOT NULL REFERENCES public.tournament_stages(id) ON DELETE CASCADE,
  pool_id UUID NOT NULL REFERENCES public.tournament_team_group_pools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE CASCADE,
  seed_number INTEGER NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_team_group_pool_members_seed_positive CHECK (seed_number IS NULL OR seed_number > 0),
  CONSTRAINT tournament_team_group_pool_members_unique_team_per_stage UNIQUE (user_id, stage_id, team_id)
);

CREATE TABLE IF NOT EXISTS public.tournament_team_group_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id UUID NOT NULL REFERENCES public.tournament_stages(id) ON DELETE CASCADE,
  pool_id UUID NOT NULL REFERENCES public.tournament_team_group_pools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  round_index INTEGER NOT NULL,
  match_index INTEGER NOT NULL,
  team_a_id UUID NULL REFERENCES public.tournament_teams(id) ON DELETE SET NULL,
  team_b_id UUID NULL REFERENCES public.tournament_teams(id) ON DELETE SET NULL,
  score_a INTEGER NULL,
  score_b INTEGER NULL,
  winner_team_id UUID NULL REFERENCES public.tournament_teams(id) ON DELETE SET NULL,
  match_status TEXT NOT NULL DEFAULT 'pending',
  completed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_team_group_matches_round_positive CHECK (round_index > 0),
  CONSTRAINT tournament_team_group_matches_match_positive CHECK (match_index > 0),
  CONSTRAINT tournament_team_group_matches_scores_non_negative CHECK (
    (score_a IS NULL OR score_a >= 0)
    AND (score_b IS NULL OR score_b >= 0)
  ),
  CONSTRAINT tournament_team_group_matches_status_allowed CHECK (match_status IN ('draft', 'pending', 'ready', 'completed', 'locked', 'cancelled')),
  CONSTRAINT tournament_team_group_matches_unique_order UNIQUE (user_id, stage_id, pool_id, round_index, match_index)
);

CREATE INDEX IF NOT EXISTS idx_tournament_team_group_pools_stage_order
  ON public.tournament_team_group_pools (stage_id, pool_order);

CREATE INDEX IF NOT EXISTS idx_tournament_team_group_pool_members_stage_pool
  ON public.tournament_team_group_pool_members (stage_id, pool_id);

CREATE INDEX IF NOT EXISTS idx_tournament_team_group_pool_members_team
  ON public.tournament_team_group_pool_members (team_id);

CREATE INDEX IF NOT EXISTS idx_tournament_team_group_matches_stage_pool_round
  ON public.tournament_team_group_matches (stage_id, pool_id, round_index, match_index);

CREATE INDEX IF NOT EXISTS idx_tournament_team_group_matches_stage_status
  ON public.tournament_team_group_matches (stage_id, match_status);

CREATE OR REPLACE FUNCTION public.set_tournament_team_group_pools_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_tournament_team_group_pool_members_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_tournament_team_group_matches_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tournament_team_group_pools_updated_at ON public.tournament_team_group_pools;
CREATE TRIGGER trg_tournament_team_group_pools_updated_at
BEFORE UPDATE ON public.tournament_team_group_pools
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_team_group_pools_updated_at();

DROP TRIGGER IF EXISTS trg_tournament_team_group_pool_members_updated_at ON public.tournament_team_group_pool_members;
CREATE TRIGGER trg_tournament_team_group_pool_members_updated_at
BEFORE UPDATE ON public.tournament_team_group_pool_members
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_team_group_pool_members_updated_at();

DROP TRIGGER IF EXISTS trg_tournament_team_group_matches_updated_at ON public.tournament_team_group_matches;
CREATE TRIGGER trg_tournament_team_group_matches_updated_at
BEFORE UPDATE ON public.tournament_team_group_matches
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_team_group_matches_updated_at();

ALTER TABLE public.tournament_team_group_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_team_group_pool_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_team_group_matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tournament_team_group_pools_owner_select ON public.tournament_team_group_pools;
CREATE POLICY tournament_team_group_pools_owner_select
  ON public.tournament_team_group_pools
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_pools_owner_insert ON public.tournament_team_group_pools;
CREATE POLICY tournament_team_group_pools_owner_insert
  ON public.tournament_team_group_pools
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_pools_owner_update ON public.tournament_team_group_pools;
CREATE POLICY tournament_team_group_pools_owner_update
  ON public.tournament_team_group_pools
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_pools_owner_delete ON public.tournament_team_group_pools;
CREATE POLICY tournament_team_group_pools_owner_delete
  ON public.tournament_team_group_pools
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_pool_members_owner_select ON public.tournament_team_group_pool_members;
CREATE POLICY tournament_team_group_pool_members_owner_select
  ON public.tournament_team_group_pool_members
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_pool_members_owner_insert ON public.tournament_team_group_pool_members;
CREATE POLICY tournament_team_group_pool_members_owner_insert
  ON public.tournament_team_group_pool_members
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_pool_members_owner_update ON public.tournament_team_group_pool_members;
CREATE POLICY tournament_team_group_pool_members_owner_update
  ON public.tournament_team_group_pool_members
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_pool_members_owner_delete ON public.tournament_team_group_pool_members;
CREATE POLICY tournament_team_group_pool_members_owner_delete
  ON public.tournament_team_group_pool_members
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_matches_owner_select ON public.tournament_team_group_matches;
CREATE POLICY tournament_team_group_matches_owner_select
  ON public.tournament_team_group_matches
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_matches_owner_insert ON public.tournament_team_group_matches;
CREATE POLICY tournament_team_group_matches_owner_insert
  ON public.tournament_team_group_matches
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_matches_owner_update ON public.tournament_team_group_matches;
CREATE POLICY tournament_team_group_matches_owner_update
  ON public.tournament_team_group_matches
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_group_matches_owner_delete ON public.tournament_team_group_matches;
CREATE POLICY tournament_team_group_matches_owner_delete
  ON public.tournament_team_group_matches
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_team_group_pools TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_team_group_pool_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_team_group_matches TO authenticated;
