-- SAFETY-P10
-- Safe plugin-only participant profile merge utility.

CREATE OR REPLACE FUNCTION public.merge_tournament_participant_profiles(
  p_source_profile_id UUID,
  p_target_profile_id UUID
)
RETURNS TABLE (
  source_profile_id UUID,
  target_profile_id UUID,
  moved_participant_count INTEGER,
  copied_badge_count INTEGER
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_source_profile public.participant_profiles%ROWTYPE;
  v_target_profile public.participant_profiles%ROWTYPE;
  v_moved_participant_count INTEGER := 0;
  v_copied_badge_count INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated user required.';
  END IF;

  IF p_source_profile_id IS NULL OR p_target_profile_id IS NULL THEN
    RAISE EXCEPTION 'Source dan target profile wajib dipilih.';
  END IF;

  IF p_source_profile_id = p_target_profile_id THEN
    RAISE EXCEPTION 'Pilih rekod sasaran yang berbeza.';
  END IF;

  SELECT *
  INTO v_source_profile
  FROM public.participant_profiles
  WHERE id = p_source_profile_id
    AND user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rekod sumber tidak ditemui.';
  END IF;

  SELECT *
  INTO v_target_profile
  FROM public.participant_profiles
  WHERE id = p_target_profile_id
    AND user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rekod sasaran tidak ditemui.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.tournament_participants source_link
    INNER JOIN public.tournament_participants target_link
      ON target_link.user_id = source_link.user_id
     AND target_link.tournament_id = source_link.tournament_id
     AND target_link.id <> source_link.id
    WHERE source_link.user_id = v_user_id
      AND source_link.profile_id = p_source_profile_id
      AND target_link.profile_id = p_target_profile_id
  ) THEN
    RAISE EXCEPTION 'Merge diblok: kedua-dua profil sudah dipakai dalam tournament yang sama.';
  END IF;

  UPDATE public.participant_profiles
  SET
    full_name = COALESCE(
      NULLIF(btrim(v_target_profile.full_name), ''),
      NULLIF(btrim(v_source_profile.full_name), ''),
      NULL
    ),
    phone_number = COALESCE(
      NULLIF(btrim(v_target_profile.phone_number), ''),
      NULLIF(btrim(v_source_profile.phone_number), ''),
      NULL
    ),
    last_joined_at = CASE
      WHEN v_target_profile.last_joined_at IS NULL THEN v_source_profile.last_joined_at
      WHEN v_source_profile.last_joined_at IS NULL THEN v_target_profile.last_joined_at
      ELSE GREATEST(v_target_profile.last_joined_at, v_source_profile.last_joined_at)
    END
  WHERE id = p_target_profile_id
    AND user_id = v_user_id;

  UPDATE public.tournament_participants
  SET profile_id = p_target_profile_id
  WHERE user_id = v_user_id
    AND profile_id = p_source_profile_id;

  GET DIAGNOSTICS v_moved_participant_count = ROW_COUNT;

  WITH inserted_badges AS (
    INSERT INTO public.participant_profile_badges (
      profile_id,
      user_id,
      badge_key,
      badge_label,
      unlocked_at,
      source_tournament_id,
      source_run_id,
      metadata_json,
      created_at
    )
    SELECT
      p_target_profile_id,
      v_user_id,
      badge_key,
      badge_label,
      unlocked_at,
      source_tournament_id,
      source_run_id,
      metadata_json,
      created_at
    FROM public.participant_profile_badges source_badge
    WHERE source_badge.user_id = v_user_id
      AND source_badge.profile_id = p_source_profile_id
      AND NOT EXISTS (
        SELECT 1
        FROM public.participant_profile_badges target_badge
        WHERE target_badge.user_id = v_user_id
          AND target_badge.profile_id = p_target_profile_id
          AND target_badge.badge_key = source_badge.badge_key
      )
    RETURNING id
  )
  SELECT COUNT(*)::INTEGER
  INTO v_copied_badge_count
  FROM inserted_badges;

  DELETE FROM public.participant_profiles
  WHERE id = p_source_profile_id
    AND user_id = v_user_id;

  RETURN QUERY
  SELECT
    p_source_profile_id,
    p_target_profile_id,
    v_moved_participant_count,
    v_copied_badge_count;
END;
$$;

REVOKE ALL ON FUNCTION public.merge_tournament_participant_profiles(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_tournament_participant_profiles(UUID, UUID) TO authenticated;
