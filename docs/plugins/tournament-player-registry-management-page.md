# Tournament Player Registry Management Page (SAFETY-P4)

Date: 2026-03-10  
Scope: Plugin-only player registry page for editing reusable player records and reviewing tournament participation history.

## What Was Added
- New tournament plugin route: `/plugins/tournament/players`
- New tournament plugin route: `/plugins/tournament/players/:profileId`
- New Tournament sidebar item: `Players`
- Player registry management page with:
  - search by IGN, name, or phone
  - reusable player registry list
  - mobile-first, compact card scan layout
  - direct tap/click from registry card to individual player page
  - create player modal
  - direct navigation to individual player page for full detail
- Dedicated individual player page for future gamify expansion
- Safe profile merge flow from the individual player page:
  - choose a target registry profile
  - keep target IGN as the canonical profile
  - move linked tournament participant rows to the target profile
  - preserve old tournament snapshots
  - block merge when both profiles are already used in the same tournament
- Individual player page now organized as:
  - `Overview`
  - `Gamify`
  - `History`
  - `Timeline`
- Player detail activity surfaces now support shared date range filtering:
  - `All Time`
  - `30 Days`
  - `90 Days`
  - `YTD`
- `Overview` now uses a dedicated presentation panel for:
  - hero summary
  - latest activity
  - milestone highlights
  - profile signals
- `History` now uses a dedicated presentation panel for:
  - history summary strip
  - richer event cards
  - quick action links to organizer/public tournament views
- Centralized service-layer queries for:
  - registry list
  - per-player history
  - create player profile
  - update player profile

## Current Data Model Policy
- `participant_profiles` remains the reusable registry source of truth
- `tournament_participants` remains the per-tournament snapshot
- Editing a registry profile does **not** rewrite old tournament snapshots
- Tournament history uses the stored snapshot IGN from the relevant tournament entry
- Safe merge updates `tournament_participants.profile_id`, but does **not** rewrite old `display_name` snapshots
- Safe merge preserves missing badge rows on the target profile, then refreshes target gamify state from live history

## UI Responsibility Split
- Registry page manages reusable player data and historical visibility
- Registry list now exposes lightweight gamify context (`level`, `XP`, `champion`, streak) without moving stat logic into the page
- Registry list intentionally stays compact:
  - IGN
  - name
  - phone
  - lightweight gamify chips only
- Individual player page is the home for richer stats, gamify, history, and long-form profile detail
- `History` and `Timeline` share the same date-filter state so activity review stays predictable
- Tabbed layout keeps event-day scanning lighter without moving data logic into UI components
- Dedicated presentation panels keep the page scalable without pushing summary logic into the route component
- Registry page no longer tries to preview full history inline; that responsibility stays on the individual player page
- Tournament participant modal remains focused on fast event-day add participant flow
- Bracket/results/tournament engine logic stays unchanged

## Why This Exists Before Gamify
- History and registry edits now have a single plugin-owned home
- Future gamify stats can attach to the selected player summary panel cleanly
- This avoids overloading the add participant modal with history and badge logic

## Deliberate Boundaries
- No integration with core `clients` / `pelanggan`
- No automatic back-write to historical tournament rows
- No public player profile page yet

## Follow-Up Direction
- SAFETY-P5: Participation history summary polish (`Joined Nx`, last result chips in add modal)
- SAFETY-P6: Gamify stats foundation (`champion_count`, streaks, badge unlock model)
