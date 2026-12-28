-- SAFETY-T1B
-- Team single-elimination engine foundation (parallel to individual engine).

CREATE TABLE IF NOT EXISTS public.tournament_team_bracket_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  stage_id UUID NOT NULL REFERENCES public.tournament_stages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bracket_type TEXT NOT NULL CHECK (bracket_type IN ('single_elimination')),
  snapshot_status TEXT NOT NULL DEFAULT 'prepared' CHECK (snapshot_status IN ('draft', 'prepared', 'archived')),
  team_count INTEGER NOT NULL DEFAULT 0 CHECK (team_count >= 0),
  seeded_count INTEGER NOT NULL DEFAULT 0 CHECK (seeded_count >= 0),
  snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tournament_team_bracket_snapshots_tournament_created
  ON public.tournament_team_bracket_snapshots (tournament_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_team_bracket_snapshots_prepared_stage_unique
  ON public.tournament_team_bracket_snapshots (stage_id)
  WHERE snapshot_status = 'prepared';

CREATE TABLE IF NOT EXISTS public.tournament_team_bracket_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  stage_id UUID NOT NULL REFERENCES public.tournament_stages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  snapshot_id UUID NOT NULL REFERENCES public.tournament_team_bracket_snapshots(id) ON DELETE CASCADE,
  bracket_type TEXT NOT NULL CHECK (bracket_type IN ('single_elimination')),
  status TEXT NOT NULL DEFAULT 'prepared' CHECK (status IN ('draft', 'prepared', 'archived', 'completed')),
  total_rounds INTEGER NOT NULL DEFAULT 1 CHECK (total_rounds >= 1),
  team_count INTEGER NOT NULL DEFAULT 0 CHECK (team_count >= 0),
  champion_name TEXT NULL,
  champion_seed_number INTEGER NULL CHECK (champion_seed_number BETWEEN 1 AND 4096),
  champion_snapshot_ref UUID NULL,
  final_match_id UUID NULL,
  completed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_team_bracket_runs_prepared_stage_unique
  ON public.tournament_team_bracket_runs (stage_id)
  WHERE status = 'prepared';

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_team_bracket_runs_prepared_snapshot_unique
  ON public.tournament_team_bracket_runs (snapshot_id)
  WHERE status = 'prepared';

CREATE INDEX IF NOT EXISTS idx_tournament_team_bracket_runs_tournament_created
  ON public.tournament_team_bracket_runs (tournament_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.tournament_team_bracket_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.tournament_team_bracket_runs(id) ON DELETE CASCADE,
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  stage_id UUID NOT NULL REFERENCES public.tournament_stages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  round_index INTEGER NOT NULL CHECK (round_index >= 1),
  match_index INTEGER NOT NULL CHECK (match_index >= 1),
  source_snapshot_id UUID NOT NULL REFERENCES public.tournament_team_bracket_snapshots(id) ON DELETE CASCADE,
  seed_a INTEGER NULL CHECK (seed_a BETWEEN 1 AND 4096),
  seed_b INTEGER NULL CHECK (seed_b BETWEEN 1 AND 4096),
  team_a_name TEXT NULL,
  team_b_name TEXT NULL,
  team_a_snapshot_ref UUID NULL,
  team_b_snapshot_ref UUID NULL,
  match_status TEXT NOT NULL DEFAULT 'locked' CHECK (match_status IN ('pending', 'ready', 'bye', 'completed', 'locked')),
  score_a INTEGER NULL,
  score_b INTEGER NULL,
  winner_team_name TEXT NULL,
  winner_seed_number INTEGER NULL CHECK (winner_seed_number BETWEEN 1 AND 4096),
  winner_source_slot TEXT NULL CHECK (winner_source_slot IN ('A', 'B', 'BYE')),
  winner_snapshot_ref UUID NULL,
  completed_at TIMESTAMPTZ NULL,
  winner_slot_target_id UUID NULL REFERENCES public.tournament_team_bracket_matches(id) ON DELETE SET NULL,
  loser_slot_target_id UUID NULL REFERENCES public.tournament_team_bracket_matches(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_team_bracket_matches_unique_position UNIQUE (run_id, round_index, match_index),
  CONSTRAINT tournament_team_bracket_matches_score_non_negative CHECK (
    (score_a IS NULL OR score_a >= 0)
    AND (score_b IS NULL OR score_b >= 0)
  ),
  CONSTRAINT tournament_team_bracket_matches_score_pair_required CHECK (
    (score_a IS NULL AND score_b IS NULL)
    OR (score_a IS NOT NULL AND score_b IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_tournament_team_bracket_matches_run_round
  ON public.tournament_team_bracket_matches (run_id, round_index, match_index);

CREATE INDEX IF NOT EXISTS idx_tournament_team_bracket_matches_tournament_status
  ON public.tournament_team_bracket_matches (tournament_id, match_status);

ALTER TABLE public.tournament_team_bracket_runs
  DROP CONSTRAINT IF EXISTS tournament_team_bracket_runs_final_match_fkey;

ALTER TABLE public.tournament_team_bracket_runs
  ADD CONSTRAINT tournament_team_bracket_runs_final_match_fkey
  FOREIGN KEY (final_match_id)
  REFERENCES public.tournament_team_bracket_matches(id)
  ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.set_tournament_team_bracket_snapshots_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_tournament_team_bracket_runs_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.set_tournament_team_bracket_matches_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tournament_team_bracket_snapshots_updated_at ON public.tournament_team_bracket_snapshots;
CREATE TRIGGER trg_tournament_team_bracket_snapshots_updated_at
BEFORE UPDATE ON public.tournament_team_bracket_snapshots
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_team_bracket_snapshots_updated_at();

DROP TRIGGER IF EXISTS trg_tournament_team_bracket_runs_updated_at ON public.tournament_team_bracket_runs;
CREATE TRIGGER trg_tournament_team_bracket_runs_updated_at
BEFORE UPDATE ON public.tournament_team_bracket_runs
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_team_bracket_runs_updated_at();

DROP TRIGGER IF EXISTS trg_tournament_team_bracket_matches_updated_at ON public.tournament_team_bracket_matches;
CREATE TRIGGER trg_tournament_team_bracket_matches_updated_at
BEFORE UPDATE ON public.tournament_team_bracket_matches
FOR EACH ROW
EXECUTE FUNCTION public.set_tournament_team_bracket_matches_updated_at();

ALTER TABLE public.tournament_team_bracket_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_team_bracket_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_team_bracket_matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tournament_team_bracket_snapshots_owner_select ON public.tournament_team_bracket_snapshots;
CREATE POLICY tournament_team_bracket_snapshots_owner_select
  ON public.tournament_team_bracket_snapshots
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_snapshots_owner_insert ON public.tournament_team_bracket_snapshots;
CREATE POLICY tournament_team_bracket_snapshots_owner_insert
  ON public.tournament_team_bracket_snapshots
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_snapshots_owner_update ON public.tournament_team_bracket_snapshots;
CREATE POLICY tournament_team_bracket_snapshots_owner_update
  ON public.tournament_team_bracket_snapshots
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_snapshots_owner_delete ON public.tournament_team_bracket_snapshots;
CREATE POLICY tournament_team_bracket_snapshots_owner_delete
  ON public.tournament_team_bracket_snapshots
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_runs_owner_select ON public.tournament_team_bracket_runs;
CREATE POLICY tournament_team_bracket_runs_owner_select
  ON public.tournament_team_bracket_runs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_runs_owner_insert ON public.tournament_team_bracket_runs;
CREATE POLICY tournament_team_bracket_runs_owner_insert
  ON public.tournament_team_bracket_runs
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_runs_owner_update ON public.tournament_team_bracket_runs;
CREATE POLICY tournament_team_bracket_runs_owner_update
  ON public.tournament_team_bracket_runs
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_runs_owner_delete ON public.tournament_team_bracket_runs;
CREATE POLICY tournament_team_bracket_runs_owner_delete
  ON public.tournament_team_bracket_runs
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_matches_owner_select ON public.tournament_team_bracket_matches;
CREATE POLICY tournament_team_bracket_matches_owner_select
  ON public.tournament_team_bracket_matches
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_matches_owner_insert ON public.tournament_team_bracket_matches;
CREATE POLICY tournament_team_bracket_matches_owner_insert
  ON public.tournament_team_bracket_matches
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_matches_owner_update ON public.tournament_team_bracket_matches;
CREATE POLICY tournament_team_bracket_matches_owner_update
  ON public.tournament_team_bracket_matches
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS tournament_team_bracket_matches_owner_delete ON public.tournament_team_bracket_matches;
CREATE POLICY tournament_team_bracket_matches_owner_delete
  ON public.tournament_team_bracket_matches
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_team_bracket_snapshots TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_team_bracket_runs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tournament_team_bracket_matches TO authenticated;
