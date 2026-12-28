-- SAFETY-G1A
-- Tournament multi-stage foundation: stage orchestration + isolated group-stage schema.

CREATE TABLE IF NOT EXISTS public.tournament_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  stage_order INTEGER NOT NULL,
  stage_type TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_stages_stage_order_positive CHECK (stage_order > 0),
  CONSTRAINT tournament_stages_name_not_blank CHECK (char_length(btrim(name)) > 0),
  CONSTRAINT tournament_stages_type_allowed CHECK (stage_type IN ('group_stage', 'single_elimination')),
  CONSTRAINT tournament_stages_status_allowed CHECK (status IN ('draft', 'ready', 'ongoing', 'completed', 'cancelled')),
  CONSTRAINT tournament_stages_unique_order UNIQUE (user_id, tournament_id, stage_order)
);

CREATE TABLE IF NOT EXISTS public.tournament_group_pools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id UUID NOT NULL REFERENCES public.tournament_stages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pool_name TEXT NOT NULL,
  pool_order INTEGER NOT NULL,
  settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_group_pools_name_not_blank CHECK (char_length(btrim(pool_name)) > 0),
  CONSTRAINT tournament_group_pools_order_positive CHECK (pool_order > 0),
  CONSTRAINT tournament_group_pools_unique_order UNIQUE (user_id, stage_id, pool_order)
);

CREATE TABLE IF NOT EXISTS public.tournament_group_pool_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id UUID NOT NULL REFERENCES public.tournament_stages(id) ON DELETE CASCADE,
  pool_id UUID NOT NULL REFERENCES public.tournament_group_pools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES public.tournament_participants(id) ON DELETE CASCADE,
  seed_number INTEGER NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_group_pool_members_seed_positive CHECK (seed_number IS NULL OR seed_number > 0),
  CONSTRAINT tournament_group_pool_members_unique_participant_per_stage UNIQUE (user_id, stage_id, participant_id)
);

CREATE TABLE IF NOT EXISTS public.tournament_group_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id UUID NOT NULL REFERENCES public.tournament_stages(id) ON DELETE CASCADE,
  pool_id UUID NOT NULL REFERENCES public.tournament_group_pools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  round_index INTEGER NOT NULL,
  match_index INTEGER NOT NULL,
  participant_a_id UUID NULL REFERENCES public.tournament_participants(id) ON DELETE SET NULL,
  participant_b_id UUID NULL REFERENCES public.tournament_participants(id) ON DELETE SET NULL,
  score_a INTEGER NULL,
  score_b INTEGER NULL,
  winner_participant_id UUID NULL REFERENCES public.tournament_participants(id) ON DELETE SET NULL,
  match_status TEXT NOT NULL DEFAULT 'pending',
  completed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_group_matches_round_positive CHECK (round_index > 0),
  CONSTRAINT tournament_group_matches_match_positive CHECK (match_index > 0),
  CONSTRAINT tournament_group_matches_scores_non_negative CHECK (
    (score_a IS NULL OR score_a >= 0)
    AND (score_b IS NULL OR score_b >= 0)
  ),
  CONSTRAINT tournament_group_matches_status_allowed CHECK (match_status IN ('draft', 'pending', 'ready', 'completed', 'locked', 'cancelled')),
  CONSTRAINT tournament_group_matches_unique_order UNIQUE (user_id, stage_id, pool_id, round_index, match_index)
);

CREATE INDEX IF NOT EXISTS idx_tournament_stages_tournament_order
  ON public.tournament_stages (tournament_id, stage_order);

CREATE INDEX IF NOT EXISTS idx_tournament_stages_user_status
  ON public.tournament_stages (user_id, status);

CREATE INDEX IF NOT EXISTS idx_tournament_group_pools_stage_order
  ON public.tournament_group_pools (stage_id, pool_order);

CREATE INDEX IF NOT EXISTS idx_tournament_group_pool_members_stage_pool
  ON public.tournament_group_pool_members (stage_id, pool_id);

CREATE INDEX IF NOT EXISTS idx_tournament_group_pool_members_participant
  ON public.tournament_group_pool_members (participant_id);

CREATE INDEX IF NOT EXISTS idx_tournament_group_matches_stage_pool_round
  ON public.tournament_group_matches (stage_id, pool_id, round_index, match_index);

CREATE INDEX IF NOT EXISTS idx_tournament_group_matches_stage_status
  ON public.tournament_group_matches (stage_id, match_status);

CREATE OR REPLACE FUNCTION public.set_tournament_stages_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_tournament_group_pools_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_tournament_group_pool_members_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_tournament_group_matches_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tournament_stages_updated_at ON public.tournament_stages;
CREATE TRIGGER trg_tournament_stages_updated_at
BEFORE UPDATE ON public.tournament_stages
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_stages_updated_at();

DROP TRIGGER IF EXISTS trg_tournament_group_pools_updated_at ON public.tournament_group_pools;
CREATE TRIGGER trg_tournament_group_pools_updated_at
BEFORE UPDATE ON public.tournament_group_pools
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_group_pools_updated_at();

DROP TRIGGER IF EXISTS trg_tournament_group_pool_members_updated_at ON public.tournament_group_pool_members;
CREATE TRIGGER trg_tournament_group_pool_members_updated_at
BEFORE UPDATE ON public.tournament_group_pool_members
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_group_pool_members_updated_at();

DROP TRIGGER IF EXISTS trg_tournament_group_matches_updated_at ON public.tournament_group_matches;
CREATE TRIGGER trg_tournament_group_matches_updated_at
BEFORE UPDATE ON public.tournament_group_matches
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_group_matches_updated_at();

ALTER TABLE public.tournament_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_group_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_group_pool_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_group_matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tournament_stages_owner_select ON public.tournament_stages;
CREATE POLICY tournament_stages_owner_select
  ON public.tournament_stages
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_stages_owner_insert ON public.tournament_stages;
CREATE POLICY tournament_stages_owner_insert
  ON public.tournament_stages
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_stages_owner_update ON public.tournament_stages;
CREATE POLICY tournament_stages_owner_update
  ON public.tournament_stages
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_stages_owner_delete ON public.tournament_stages;
CREATE POLICY tournament_stages_owner_delete
  ON public.tournament_stages
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_pools_owner_select ON public.tournament_group_pools;
CREATE POLICY tournament_group_pools_owner_select
  ON public.tournament_group_pools
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_pools_owner_insert ON public.tournament_group_pools;
CREATE POLICY tournament_group_pools_owner_insert
  ON public.tournament_group_pools
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_pools_owner_update ON public.tournament_group_pools;
CREATE POLICY tournament_group_pools_owner_update
  ON public.tournament_group_pools
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_pools_owner_delete ON public.tournament_group_pools;
CREATE POLICY tournament_group_pools_owner_delete
  ON public.tournament_group_pools
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_pool_members_owner_select ON public.tournament_group_pool_members;
CREATE POLICY tournament_group_pool_members_owner_select
  ON public.tournament_group_pool_members
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_pool_members_owner_insert ON public.tournament_group_pool_members;
CREATE POLICY tournament_group_pool_members_owner_insert
  ON public.tournament_group_pool_members
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_pool_members_owner_update ON public.tournament_group_pool_members;
CREATE POLICY tournament_group_pool_members_owner_update
  ON public.tournament_group_pool_members
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_pool_members_owner_delete ON public.tournament_group_pool_members;
CREATE POLICY tournament_group_pool_members_owner_delete
  ON public.tournament_group_pool_members
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_matches_owner_select ON public.tournament_group_matches;
CREATE POLICY tournament_group_matches_owner_select
  ON public.tournament_group_matches
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_matches_owner_insert ON public.tournament_group_matches;
CREATE POLICY tournament_group_matches_owner_insert
  ON public.tournament_group_matches
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_matches_owner_update ON public.tournament_group_matches;
CREATE POLICY tournament_group_matches_owner_update
  ON public.tournament_group_matches
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_group_matches_owner_delete ON public.tournament_group_matches;
CREATE POLICY tournament_group_matches_owner_delete
  ON public.tournament_group_matches
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_stages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_group_pools TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_group_pool_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_group_matches TO authenticated;

INSERT INTO public.tournament_stages (
  tournament_id,
  user_id,
  stage_order,
  stage_type,
  name,
  status,
  settings_json
)
SELECT
  t.id,
  t.user_id,
  1,
  'single_elimination',
  'Knockout Stage',
  CASE
    WHEN lower(coalesce(t.status, 'draft')) IN ('ready', 'ongoing', 'completed', 'cancelled') THEN lower(t.status)
    ELSE 'draft'
  END,
  jsonb_build_object(
    'flow_mode', 'single_elimination',
    'stage_role', 'primary'
  )
FROM public.tournaments AS t
WHERE NOT EXISTS (
  SELECT 1
  FROM public.tournament_stages AS ts
  WHERE ts.tournament_id = t.id
);
