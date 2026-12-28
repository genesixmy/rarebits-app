# Tournament Participant Profile Registry Foundation (SAFETY-P1)

Date: 2026-03-09  
Scope: Plugin-owned participant registry for IGN reuse and tournament autofill.

## What Was Added
- Plugin-owned registry table: `public.participant_profiles`
- Tournament participant link: `public.tournament_participants.profile_id`
- Exact historical backfill from existing `display_name` values into IGN registry
- IGN/name/phone search lookup path for add participant modal
- Autofill flow that reuses an existing participant profile when available

## Current Identity Model
- `participant_profiles` is the reusable player registry
- `tournament_participants` remains the per-event snapshot row
- `tournament_participants.display_name` is still kept for compatibility with the current bracket engine
- For SAFETY-P1, `display_name` is treated as the tournament snapshot of the selected `IGN`
- `IGN` is constrained to a maximum of 8 characters for tournament-facing display consistency

## UX Intent
- Organizer can search an existing participant by IGN, name, or phone before adding a participant
- Organizer can create a new participant record if no prior record exists
- Selected profile is linked via `profile_id` and reused for future tournaments
- Bracket rendering uses the participant tournament snapshot `display_name`, which is kept aligned to `IGN`
- Duplicate participant entry inside the same tournament is blocked by `profile_id`, with normalized `IGN` fallback safety
- Add participant modal now surfaces lightweight history chips (`Joined`, `Champion`, `Latest`, `Last seen`) from centralized registry overview queries

## Deliberate Boundaries
- No integration with core `customers` / `clients`
- `IGN` remains the primary reusable identity inside the plugin
- Name and phone are optional registry metadata for search/autofill only
- No participant profile edit page yet
- No gamify stats or badges yet
- No aggressive historical merge beyond exact normalized IGN backfill

## Follow-Up Direction
- SAFETY-P2: participant history summary and repeated-join visibility
- SAFETY-P3: gamify stats and badge foundation
