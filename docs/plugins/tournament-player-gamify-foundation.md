# Tournament Player Gamify Foundation

Date: 2026-03-10  
Scope: Persistent and derived player milestones, streaks, and match-level gamify stats built from existing tournament history.

## What Was Added
- Centralized player summary helper:
  - `src/plugins/tournament/config/playerProfileSummary.js`
- Plugin-owned persistent gamify tables:
  - `public.participant_profile_stats`
  - `public.participant_profile_badges`
- Centralized XP/level progression helper:
  - `src/plugins/tournament/config/playerProfileProgression.js`
- Derived stats shown on shared player profile sections:
  - total joined tournaments
  - champion count
  - latest result
  - current champion streak
  - best champion streak
- Persistent match stats shown in gamify surfaces:
  - match win count
  - match loss count
  - win rate
- Persistent progression shown on individual player page:
  - XP
  - level
  - progress toward next level
- Gamify tab now uses a dedicated presentation panel:
  - visual badge showcase
  - next milestone preview
  - momentum/latest activity summary
  - badge source drill-down for unlock context
- Player detail now supports an activity timeline view that combines:
  - tournament joins
  - recorded result events
  - badge unlock events
- Derived player archetype/title surfaces:
  - New Challenger
  - Regular Contender
  - Win Grinder
  - Crowned Player
  - Streak Master
  - Triple Crown
- Derived milestone chips:
  - First Join
  - 3 Events
  - 5 Events
  - 10 Events
  - First Crown
  - Triple Crown
  - First Win
  - 5 Match Wins
  - 10 Match Wins
  - 20 Match Wins
  - Double Crown
  - Hot Streak
  - Streak Master

## Match Aggregation Model
- Match win/loss is derived from `public.tournament_bracket_matches`
- Only the latest relevant run per tournament is counted
- Only completed matches with a confirmed winner are counted
- `bye` placeholder states are not counted as wins in this phase

This keeps stats aligned with the existing run/history truth model and avoids double-counting archived or replaced runs.

## XP / Level Model
- `joined_tournaments_count * 50 XP`
- `completed_tournaments_count * 25 XP`
- `champion_count * 100 XP`
- `match_win_count * 15 XP`
- `best_champion_streak * 20 XP`
- `100 XP` per level

This keeps progression deterministic, cheap to recompute, and isolated from bracket engine logic.

## Refinement Notes
- XP now rewards real match performance through match wins, not only tournament attendance/finalization.
- Locked milestones now carry progress metadata:
  - current value
  - target value
  - remaining count
  - progress percent
- UI can therefore show `Next Milestones` as progression targets instead of plain static cards.
- Overview/leaderboard surfaces prefer recomputed level/XP if persistent stats are stale, so display stays consistent even before a manual sync.
- Player title/archetype is derived from existing summary + progression, not stored as a separate source of truth.
- Badge source drill-down is resolved from:
  - `source_tournament_id`
  - `source_run_id`
  - stored `metadata_json.summary_snapshot`
  and enriched in the service layer before reaching the UI.
- Activity timeline is derived from existing `history + badges`, not stored as a separate event log.

## Important Boundary
- Persistent stats/badges remain plugin-owned only
- XP / level is lightweight progression only
- No global ranking / ELO system
- No bracket engine change
- Finalization and participant add/remove flows now sync gamify state without becoming the source of truth for bracket logic

## Why This Approach
- Low risk: uses history already stored by the plugin
- Keeps gamify logic centralized instead of scattering counts in page components
- Keeps the player detail page readable by separating shared summary/history from dedicated gamify presentation

## Follow-Up Direction
- Richer player profile timeline
- Optional leaderboard page built on persistent stats
- Optional bye-win tracking if bracket analytics needs it later
