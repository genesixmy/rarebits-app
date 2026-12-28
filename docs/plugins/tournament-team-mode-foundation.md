# Tournament Team Mode Foundation

## Scope
- This document covers `SAFETY-T1A` only.
- Team tournaments are introduced as a parallel mode under the Tournament plugin.
- Current scope is limited to:
  - tournament `competition_mode`
  - tournament-scoped team/roster data
  - team tournament create path
  - organizer team roster setup UI

## Boundaries
- All team mode code stays inside `src/plugins/tournament/` and plugin-owned Supabase objects.
- Core RareBits business domains are not touched.
- Existing individual tournaments remain unchanged.
- Team results do not feed individual player gamify in this phase.

## Data Model
- `tournaments.competition_mode`
  - `individual`
  - `team`
- `tournament_teams`
  - tournament-scoped teams
  - optional seed
  - stored status (`draft` / `ready`)
- `tournament_team_members`
  - tournament-scoped roster members
  - linked to `participant_profiles`
  - fixed `member_order`

## Validation Rules
- Team mode v1 uses exactly `5` active players per team.
- One player can only belong to one team within the same tournament.
- Team names must be unique within a tournament.
- Team seeds must be unique when provided.

## Create Wizard Model
- `Competition Mode` is selected in step 1.
- `Individual` keeps the existing template-driven path.
- `Team` switches to a `Custom Team Tournament` path.
- Team mode keeps stage flow selection (`single_elimination` or `group_to_single_elimination`) for future phases, but Phase A only unlocks roster setup.

## Organizer UX Model
- Team tournaments replace the `Participants` tab with a `Teams` tab.
- Organizer can:
  - create a team
  - assign exactly 5 players from the registry
  - edit team name / seed / roster order
  - delete a team
- Later phases extend this with:
  - `Groups` for team round robin + qualification review
  - `Bracket` / `Results` for team knockout
  - public spectator remains deferred

## Why This Is Parallel
- Team mode does not reuse individual participant, group match, or bracket tables.
- This avoids coupling the mature individual engine to team-specific assumptions.
- Later phases will add separate team group-stage and team knockout engines.

## Intentionally Not Implemented Yet
- team bracket matches
- team group-stage matches
- team qualification handoff
- public spectator for team tournaments
- team gamify
- substitutions / bench players
