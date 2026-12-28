# Tournament Multi-Stage Foundation

Date: 2026-03-10  
Scope: `SAFETY-G1A` + `SAFETY-G1B` + `SAFETY-G1C` + `SAFETY-G1D` + `SAFETY-G1E` + `SAFETY-G1F` foundation.

## What Was Added
- `tournament_stages`
- `tournament_group_pools`
- `tournament_group_pool_members`
- `tournament_group_matches`

These tables are plugin-owned and isolated under the Tournament plugin schema boundary.

## Why Stages Are Separate
RareBits already has a working Single Elimination engine:
- bracket snapshots
- bracket runs
- match entities
- winner propagation
- finalize / reopen safety

Group-stage logic should not be forced into that knockout model.  
Instead, tournament stages act as orchestration:

- stage 1 can be `group_stage`
- stage 2 can be `single_elimination`

This keeps group logic and knockout logic separate, which reduces coupling and avoids turning `tournament_bracket_matches` into a mixed-format table.

## Current Scope
Current foundation intentionally includes:
- stage schema
- group schema foundation
- RLS/policies
- default stage bootstrap for existing and newly created tournaments
- centralized service helpers for fetching stage/group records
- minimal hybrid create flow bootstrap
- group pool bootstrap
- auto group assignment
- round robin group match generation
- group match result entry
- derived standings
- qualifier preview
- knockout handoff into existing Single Elimination engine
- stage visibility in Tournament Detail > Overview
- `Groups` organizer tab for setup visibility

## What Is Still Deferred
Not included yet:
- manual move / fine-grained group assignment UI
- manual tiebreak override UI
- advanced qualification rules (best third place / wildcard)
- public multi-stage spectator flow
- multi-stage spectator switching between groups and knockout

## Default Stage Behavior
For tournaments created today, the service bootstraps:
- `stage_order = 1`
- `stage_type = single_elimination`
- `name = Knockout Stage`

For tournaments created with hybrid flow:
- `stage_order = 1` -> `Group Stage`
- `stage_order = 2` -> `Knockout Stage`

Hybrid create flow currently stores:
- group count
- qualifiers per group
- group match format
- group round time

Knockout stage remains `single_elimination` in this phase.

## Existing Tournament Backfill
Migration backfills one default stage for existing tournaments that do not already have stage rows.

Backfill status mapping:
- tournament `draft` -> stage `draft`
- tournament `ready` -> stage `ready`
- tournament `ongoing` -> stage `ongoing`
- tournament `completed` -> stage `completed`
- tournament `cancelled` -> stage `cancelled`

## G1B Organizer Controls
The `Groups` tab currently supports:
- create group pools from hybrid settings
- auto assign eligible tournament participants into pools
- clear assignments safely before results exist
- generate round robin matches per pool
- save group match results
- clear completed match result for correction
- view derived standings per pool
- preview qualifiers for knockout
- generate knockout stage from qualifiers

Safety rule:
- assignment/match regeneration is blocked if completed group matches already exist

## G1D UX Hardening
The current `Groups` tab was compacted after the initial G1C flow to reduce wasted vertical space:
- one pool per row instead of side-by-side stretch
- standings remain visible at the top of each pool card
- round robin matches are collapsed by default
- group match result entry uses a tighter inline layout
- manual move player between pools
- lightweight reseed controls within the same pool

This keeps the full organizer flow available without forcing every match editor to stay open at once.

Safety rule:
- manual move / reseed will clear generated group matches that are not completed yet
- if any group match is already `completed`, manual assignment edits are blocked

## G1E Qualification Review + Tiebreak Override
Additional organizer safety now exists before knockout handoff:
- qualifier preview must be explicitly reviewed and confirmed
- knockout generation is blocked until review is confirmed
- qualification review is automatically reset when group results or assignments change

For tie edge cases after pool matches are complete:
- organizer can manually reorder final standing rows within a pool
- override order is stored in `tournament_group_pools.settings_json`
- override can be cleared at the pool level

This keeps tiebreak overrides isolated from assignment seed order and avoids mixing manual ranking into the knockout match engine.

## G1F Group Result UX Polish
The organizer flow was tightened further without changing engine logic:
- group score entry now supports safe autosave when a valid complete score is entered
- pool headers show clearer completion state (`Setup`, `In Progress`, `Pool Complete`)
- qualification review panel shows a compact readiness checklist
- qualifier preview copy was simplified for faster scanning

The result is a shorter event-day workflow while keeping review confirmation and knockout handoff safety intact.

## G1G Public Multi-Stage Spectator View
The public spectator route now supports multi-stage tournaments:
- group stage standings
- group stage match list
- qualifier preview
- stage switching between `Group Stage` and `Single Elimination` when knockout is available

Public data remains read-only and is still served through the narrow RPC:
- `public.get_tournament_public_view(p_public_code text)`

Organizer-only controls remain excluded.

## G1C Result + Qualification Rules
Current standings are derived from group matches using:
1. points
2. wins
3. score differential
4. direct head-to-head (two-player tie only)
5. seed order
6. display name

Current qualification rule:
- `top_n_per_group`

Current knockout handoff:
- qualifiers are converted into a prepared Single Elimination snapshot
- a knockout run is generated using the existing bracket engine
- group stage is marked `completed`
- knockout stage is marked `ready`

## Extension Points
Central helpers and fetchers added in this phase now support:
- group pool assignment
- group match generation
- derived standings
- qualification preview
- knockout stage handoff

The next safe step is `SAFETY-G1D`:
- richer knockout handoff controls if needed
- public multi-stage spectator support when organizer flow is stable
