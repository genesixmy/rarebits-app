DROP FUNCTION IF EXISTS public.get_tournament_public_view(TEXT);

CREATE OR REPLACE FUNCTION public.get_tournament_public_view(p_public_code TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
WITH selected_tournament AS (
  SELECT
    t.id,
    t.name,
    t.public_code,
    t.category,
    t.bracket_type,
    t.status,
    t.event_date,
    t.venue,
    t.max_players,
    t.match_format,
    t.round_time_minutes,
    t.created_at,
    t.updated_at,
    COALESCE(t.settings_json->>'stage_flow', 'single_elimination') AS stage_flow,
    COALESCE(t.settings_json->'group_stage', '{}'::jsonb) AS group_stage_settings
  FROM public.tournaments t
  WHERE t.public_code = p_public_code
  LIMIT 1
),
selected_stages AS (
  SELECT
    s.id,
    s.tournament_id,
    s.stage_order,
    s.stage_type,
    s.name,
    s.status,
    s.settings_json,
    s.created_at,
    s.updated_at
  FROM public.tournament_stages s
  JOIN selected_tournament t
    ON t.id = s.tournament_id
  ORDER BY s.stage_order ASC, s.created_at ASC
),
selected_group_stage AS (
  SELECT *
  FROM selected_stages
  WHERE stage_type = 'group_stage'
  ORDER BY stage_order ASC
  LIMIT 1
),
selected_runs AS (
  SELECT
    r.id,
    r.tournament_id,
    r.bracket_type,
    r.status,
    r.total_rounds,
    r.participant_count,
    r.champion_name,
    r.champion_seed_number,
    r.completed_at,
    r.created_at,
    r.updated_at
  FROM public.tournament_bracket_runs r
  JOIN selected_tournament t
    ON t.id = r.tournament_id
  WHERE r.status IN ('prepared', 'draft', 'completed')
),
selected_display_run AS (
  SELECT *
  FROM selected_runs r
  ORDER BY
    CASE
      WHEN r.status IN ('prepared', 'draft') THEN 0
      WHEN r.status = 'completed' THEN 1
      ELSE 2
    END,
    r.updated_at DESC,
    r.created_at DESC,
    r.id DESC
  LIMIT 1
),
stages_payload AS (
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'stage_order', s.stage_order,
        'stage_type', s.stage_type,
        'name', s.name,
        'status', s.status,
        'settings_json', COALESCE(s.settings_json, '{}'::jsonb),
        'created_at', s.created_at,
        'updated_at', s.updated_at
      )
      ORDER BY s.stage_order, s.created_at
    ),
    '[]'::jsonb
  ) AS stages
  FROM selected_stages s
),
group_pools_payload AS (
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'pool_name', p.pool_name,
        'pool_order', p.pool_order,
        'settings_json', COALESCE(p.settings_json, '{}'::jsonb),
        'created_at', p.created_at,
        'updated_at', p.updated_at
      )
      ORDER BY p.pool_order, p.created_at
    ),
    '[]'::jsonb
  ) AS pools
  FROM public.tournament_group_pools p
  JOIN selected_group_stage s
    ON s.id = p.stage_id
),
group_pool_members_payload AS (
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'pool_id', m.pool_id,
        'participant_id', m.participant_id,
        'seed_number', m.seed_number,
        'display_name', tp.display_name,
        'created_at', m.created_at,
        'updated_at', m.updated_at
      )
      ORDER BY p.pool_order, m.seed_number NULLS LAST, m.created_at
    ),
    '[]'::jsonb
  ) AS pool_members
  FROM public.tournament_group_pool_members m
  JOIN selected_group_stage s
    ON s.id = m.stage_id
  JOIN public.tournament_group_pools p
    ON p.id = m.pool_id
  LEFT JOIN public.tournament_participants tp
    ON tp.id = m.participant_id
),
group_matches_payload AS (
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'pool_id', m.pool_id,
        'round_index', m.round_index,
        'match_index', m.match_index,
        'participant_a_id', m.participant_a_id,
        'participant_b_id', m.participant_b_id,
        'score_a', m.score_a,
        'score_b', m.score_b,
        'winner_participant_id', m.winner_participant_id,
        'match_status', m.match_status,
        'completed_at', m.completed_at,
        'created_at', m.created_at,
        'updated_at', m.updated_at
      )
      ORDER BY p.pool_order, m.round_index, m.match_index
    ),
    '[]'::jsonb
  ) AS matches
  FROM public.tournament_group_matches m
  JOIN selected_group_stage s
    ON s.id = m.stage_id
  JOIN public.tournament_group_pools p
    ON p.id = m.pool_id
),
matches_payload AS (
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'round_index', m.round_index,
        'match_index', m.match_index,
        'seed_a', m.seed_a,
        'seed_b', m.seed_b,
        'participant_a_name', m.participant_a_name,
        'participant_b_name', m.participant_b_name,
        'match_status', m.match_status,
        'score_a', m.score_a,
        'score_b', m.score_b,
        'winner_participant_name', m.winner_participant_name,
        'winner_seed_number', m.winner_seed_number,
        'winner_source_slot', m.winner_source_slot,
        'completed_at', m.completed_at
      )
      ORDER BY m.round_index, m.match_index
    ),
    '[]'::jsonb
  ) AS matches
  FROM public.tournament_bracket_matches m
  JOIN selected_display_run r
    ON r.id = m.run_id
),
runs_payload AS (
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'bracket_type', r.bracket_type,
        'status', r.status,
        'total_rounds', r.total_rounds,
        'participant_count', r.participant_count,
        'champion_name', r.champion_name,
        'champion_seed_number', r.champion_seed_number,
        'completed_at', r.completed_at,
        'created_at', r.created_at,
        'updated_at', r.updated_at
      )
      ORDER BY
        CASE
          WHEN r.status IN ('prepared', 'draft') THEN 0
          WHEN r.status = 'completed' THEN 1
          ELSE 2
        END,
        r.updated_at DESC,
        r.created_at DESC
    ),
    '[]'::jsonb
  ) AS runs
  FROM selected_runs r
)
SELECT CASE
  WHEN EXISTS (SELECT 1 FROM selected_tournament) THEN (
    jsonb_build_object(
      'tournament',
      (
        SELECT jsonb_build_object(
          'name', t.name,
          'public_code', t.public_code,
          'category', t.category,
          'bracket_type', t.bracket_type,
          'status', t.status,
          'stage_flow', t.stage_flow,
          'group_stage_settings', t.group_stage_settings,
          'event_date', t.event_date,
          'venue', t.venue,
          'max_players', t.max_players,
          'match_format', t.match_format,
          'round_time_minutes', t.round_time_minutes,
          'created_at', t.created_at,
          'updated_at', t.updated_at
        )
        FROM selected_tournament t
      ),
      'stages',
      (SELECT stages FROM stages_payload),
      'group_stage',
      (
        SELECT CASE
          WHEN s.id IS NULL THEN NULL
          ELSE jsonb_build_object(
            'stage', jsonb_build_object(
              'id', s.id,
              'stage_order', s.stage_order,
              'stage_type', s.stage_type,
              'name', s.name,
              'status', s.status,
              'settings_json', COALESCE(s.settings_json, '{}'::jsonb),
              'created_at', s.created_at,
              'updated_at', s.updated_at
            ),
            'pools', (SELECT pools FROM group_pools_payload),
            'pool_members', (SELECT pool_members FROM group_pool_members_payload),
            'matches', (SELECT matches FROM group_matches_payload)
          )
        END
        FROM selected_group_stage s
      ),
      'display_run',
      (
        SELECT CASE
          WHEN r.id IS NULL THEN NULL
          ELSE jsonb_build_object(
            'id', r.id,
            'bracket_type', r.bracket_type,
            'status', r.status,
            'total_rounds', r.total_rounds,
            'participant_count', r.participant_count,
            'champion_name', r.champion_name,
            'champion_seed_number', r.champion_seed_number,
            'completed_at', r.completed_at,
            'created_at', r.created_at,
            'updated_at', r.updated_at
          )
        END
        FROM selected_display_run r
      ),
      'runs',
      (SELECT runs FROM runs_payload),
      'matches',
      (SELECT matches FROM matches_payload)
    )
  )
  ELSE NULL
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_tournament_public_view(TEXT) TO anon, authenticated;
