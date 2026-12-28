-- SAFETY-P1 guardrail
-- Enforce IGN max length for new participant profile and tournament participant writes.

ALTER TABLE public.participant_profiles
  DROP CONSTRAINT IF EXISTS participant_profiles_ign_max_length;

ALTER TABLE public.participant_profiles
  ADD CONSTRAINT participant_profiles_ign_max_length
  CHECK (char_length(btrim(ign)) <= 8) NOT VALID;

ALTER TABLE public.tournament_participants
  DROP CONSTRAINT IF EXISTS tournament_participants_display_name_max_length;

ALTER TABLE public.tournament_participants
  ADD CONSTRAINT tournament_participants_display_name_max_length
  CHECK (
    display_name IS NULL
    OR char_length(btrim(display_name)) <= 8
  ) NOT VALID;
