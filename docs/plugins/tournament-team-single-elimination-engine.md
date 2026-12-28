# Tournament Team Single Elimination Engine

## Scope
- This document covers `SAFETY-T1B` only.
- Team tournaments now support a parallel `single_elimination` engine.
- Current team mode scope is:
  - team roster setup
  - team bracket snapshot preparation
  - team bracket run generation
  - team match scoring (`BO1` / `BO3` / `BO5`)
  - winner propagation
  - reopen/reset on safe downstream state
  - team run finalization
  - team results summary

## Architecture Boundary
- Team engine remains parallel to the individual engine.
- It does **not** reuse individual bracket tables for persistence.
- It only reuses safe shared helpers where semantics are identical:
  - match scoring rules
  - visual bracket renderer shell
  - tournament stage orchestration
  - tournament status sync helper
- All persistence remains inside Tournament plugin-owned tables.

## Team Engine Tables
- `tournament_team_bracket_snapshots`
- `tournament_team_bracket_runs`
- `tournament_team_bracket_matches`

These mirror the operational shape of the individual engine, but use team-specific fields:
- `team_a_name`
- `team_b_name`
- `winner_team_name`
- team snapshot refs

## Organizer Flow
1. Setup ready teams in `Teams`
2. Prepare team snapshot
3. Generate team bracket structure
4. Enter series scores inline in bracket cards
5. Reopen match safely if downstream slot is still compatible
6. Finalize team tournament run

## Roster Lock Rule
- Team roster is editable before team bracket run exists.
- Once a prepared/completed team run exists, roster mutations are blocked in this phase.
- This keeps run state low-risk until a safe re-hand-off/rebuild flow is explicitly added.

## Results Model
- Team results are series scores only.
- Winner is derived from score for `BO3` / `BO5`.
- BO1 still supports quick winner action.
- Team results do **not** write into individual player gamify.

## Tournament Detail UX
- Team tournaments with `stage_flow = single_elimination` now expose:
  - `Overview`
  - `Teams`
  - `Bracket`
  - `Results`
- Team tournaments with `group_to_single_elimination` reuse the same knockout engine after qualifier handoff from the team group stage.

## Intentionally Not Implemented Yet
- team public spectator
- team run audit trail
- team new-run / rebuild flow
- substitutions / bench players
- team gamify
