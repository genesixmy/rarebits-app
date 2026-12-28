-- SAFETY-P10
-- Extend plugin-owned participant gamify stats with persistent match win/loss counters.

ALTER TABLE public.participant_profile_stats
  ADD COLUMN IF NOT EXISTS match_win_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS match_loss_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.participant_profile_stats
  DROP CONSTRAINT IF EXISTS participant_profile_stats_match_win_non_negative;

ALTER TABLE public.participant_profile_stats
  ADD CONSTRAINT participant_profile_stats_match_win_non_negative
  CHECK (match_win_count >= 0);

ALTER TABLE public.participant_profile_stats
  DROP CONSTRAINT IF EXISTS participant_profile_stats_match_loss_non_negative;

ALTER TABLE public.participant_profile_stats
  ADD CONSTRAINT participant_profile_stats_match_loss_non_negative
  CHECK (match_loss_count >= 0);

UPDATE public.participant_profile_stats
SET
  match_win_count = COALESCE(match_win_count, 0),
  match_loss_count = COALESCE(match_loss_count, 0);
