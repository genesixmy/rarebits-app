# Tournament Team Group Stage Engine

## Scope
- This document covers `SAFETY-T1C` only.
- Team tournaments with `stage_flow = group_to_single_elimination` now support:
  - team group pools
  - team pool assignment
  - team round-robin matches
  - derived standings
  - qualification review
  - safe handoff into the existing team knockout engine

## Architecture Boundary
- Team group-stage persistence is parallel to the individual group-stage engine.
- It does **not** reuse individual group tables.
- It only reuses safe shared helpers where semantics are identical:
  - round-robin rotation pattern
  - match score validation
  - stage orchestration
- Team public spectator remains deferred.

## Team Group Tables
- `tournament_team_group_pools`
- `tournament_team_group_pool_members`
- `tournament_team_group_matches`

These tables stay team-specific and only reference `tournament_teams`.

## Organizer Flow
1. Setup ready rosters in `Teams`
2. Open `Groups`
3. Create pools
4. Auto assign / manually move / reseed teams
5. Generate team round-robin matches
6. Enter team series scores
7. Review derived qualifiers
8. Confirm qualification review
9. Generate knockout stage
10. Continue in `Bracket`

## Qualification Model
- Qualification rule for v1 is `top_n_per_group` only.
- Standings are derived from completed team group matches.
- Tiebreak order:
  1. points
  2. wins
  3. score differential
  4. head-to-head
  5. seed / team name fallback
- Manual standing override is pool-local and stored in pool `settings_json`.

## Safety Rules
- Team roster is locked once team group matches are generated.
- Group-stage mutations are blocked after knockout stage has been generated.
- Qualification review auto-resets whenever assignments, standings, or results change.
- Team handoff writes into team knockout snapshot/run tables only.
- Team results still do **not** feed individual player gamify.

## Organizer / Knockout Separation
- `Teams` manages roster setup only.
- `Groups` manages qualifier flow only.
- `Bracket` remains the team knockout surface.
- For group-flow tournaments, knockout preparation buttons are hidden in `Bracket`; handoff must come from `Groups`.

## Intentionally Not Implemented Yet
- team public spectator
- safe team knockout re-handoff after group corrections
- team audit trail / new-run flow
- substitutions / bench players
- team gamify
