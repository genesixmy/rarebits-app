-- SAFETY-P6
-- Plugin-owned participant gamify foundation for persistent stats and unlocked badges.

CREATE TABLE IF NOT EXISTS public.participant_profile_stats (
  profile_id UUID PRIMARY KEY REFERENCES public.participant_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  joined_tournaments_count INTEGER NOT NULL DEFAULT 0,
  completed_tournaments_count INTEGER NOT NULL DEFAULT 0,
  champion_count INTEGER NOT NULL DEFAULT 0,
  current_champion_streak INTEGER NOT NULL DEFAULT 0,
  best_champion_streak INTEGER NOT NULL DEFAULT 0,
  last_joined_at TIMESTAMPTZ NULL,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT participant_profile_stats_joined_non_negative CHECK (joined_tournaments_count >= 0),
  CONSTRAINT participant_profile_stats_completed_non_negative CHECK (completed_tournaments_count >= 0),
  CONSTRAINT participant_profile_stats_champion_non_negative CHECK (champion_count >= 0),
  CONSTRAINT participant_profile_stats_current_streak_non_negative CHECK (current_champion_streak >= 0),
  CONSTRAINT participant_profile_stats_best_streak_non_negative CHECK (best_champion_streak >= 0)
);

CREATE INDEX IF NOT EXISTS idx_participant_profile_stats_user_lookup
  ON public.participant_profile_stats (user_id, updated_at DESC);

CREATE OR REPLACE FUNCTION public.set_participant_profile_stats_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  IF NEW.last_synced_at IS NULL THEN
    NEW.last_synced_at = NOW();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_participant_profile_stats_updated_at ON public.participant_profile_stats;
CREATE TRIGGER trg_participant_profile_stats_updated_at
BEFORE INSERT OR UPDATE ON public.participant_profile_stats
FOR EACH ROW
EXECUTE FUNCTION public.set_participant_profile_stats_updated_at();

ALTER TABLE public.participant_profile_stats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS participant_profile_stats_owner_select ON public.participant_profile_stats;
CREATE POLICY participant_profile_stats_owner_select
  ON public.participant_profile_stats
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS participant_profile_stats_owner_insert ON public.participant_profile_stats;
CREATE POLICY participant_profile_stats_owner_insert
  ON public.participant_profile_stats
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS participant_profile_stats_owner_update ON public.participant_profile_stats;
CREATE POLICY participant_profile_stats_owner_update
  ON public.participant_profile_stats
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS participant_profile_stats_owner_delete ON public.participant_profile_stats;
CREATE POLICY participant_profile_stats_owner_delete
  ON public.participant_profile_stats
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.participant_profile_stats TO authenticated;

CREATE TABLE IF NOT EXISTS public.participant_profile_badges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.participant_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  badge_key TEXT NOT NULL,
  badge_label TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source_tournament_id UUID NULL REFERENCES public.tournaments(id) ON DELETE SET NULL,
  source_run_id UUID NULL REFERENCES public.tournament_bracket_runs(id) ON DELETE SET NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT participant_profile_badges_key_not_blank CHECK (char_length(btrim(badge_key)) > 0),
  CONSTRAINT participant_profile_badges_label_not_blank CHECK (char_length(btrim(badge_label)) > 0),
  CONSTRAINT participant_profile_badges_unique UNIQUE (user_id, profile_id, badge_key)
);

CREATE INDEX IF NOT EXISTS idx_participant_profile_badges_user_lookup
  ON public.participant_profile_badges (user_id, profile_id, unlocked_at DESC);

ALTER TABLE public.participant_profile_badges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS participant_profile_badges_owner_select ON public.participant_profile_badges;
CREATE POLICY participant_profile_badges_owner_select
  ON public.participant_profile_badges
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS participant_profile_badges_owner_insert ON public.participant_profile_badges;
CREATE POLICY participant_profile_badges_owner_insert
  ON public.participant_profile_badges
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS participant_profile_badges_owner_update ON public.participant_profile_badges;
CREATE POLICY participant_profile_badges_owner_update
  ON public.participant_profile_badges
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS participant_profile_badges_owner_delete ON public.participant_profile_badges;
CREATE POLICY participant_profile_badges_owner_delete
  ON public.participant_profile_badges
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.participant_profile_badges TO authenticated;
