-- SAFETY-P7
-- Extend plugin-owned participant gamify stats with lightweight XP and level progression.

ALTER TABLE public.participant_profile_stats
  ADD COLUMN IF NOT EXISTS xp INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS level INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.participant_profile_stats
  DROP CONSTRAINT IF EXISTS participant_profile_stats_xp_non_negative;

ALTER TABLE public.participant_profile_stats
  ADD CONSTRAINT participant_profile_stats_xp_non_negative
  CHECK (xp >= 0);

ALTER TABLE public.participant_profile_stats
  DROP CONSTRAINT IF EXISTS participant_profile_stats_level_positive;

ALTER TABLE public.participant_profile_stats
  ADD CONSTRAINT participant_profile_stats_level_positive
  CHECK (level >= 1);

WITH progression_source AS (
  SELECT
    profile_id,
    GREATEST(
      0,
      (joined_tournaments_count * 50)
      + (completed_tournaments_count * 25)
      + (champion_count * 100)
      + (best_champion_streak * 20)
    ) AS computed_xp
  FROM public.participant_profile_stats
)
UPDATE public.participant_profile_stats AS stats
SET
  xp = progression_source.computed_xp,
  level = GREATEST(1, FLOOR(progression_source.computed_xp / 100.0)::INTEGER + 1)
FROM progression_source
WHERE progression_source.profile_id = stats.profile_id;
