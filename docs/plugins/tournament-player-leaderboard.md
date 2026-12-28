# Tournament Player Leaderboard

Date: 2026-03-10  
Scope: Plugin-only leaderboard page for Tournament player progression.

## What Was Added
- New route:
  - `/plugins/tournament/leaderboard`
- New page:
  - `src/plugins/tournament/pages/TournamentLeaderboardPage.jsx`
- New leaderboard query path:
  - `fetchTournamentPlayerLeaderboard`
  - `useTournamentPlayerLeaderboard`
- New sidebar item declared from tournament manifest:
  - `Leaderboard`

## Ranking Model
Leaderboard sorting is centralized in the Tournament service layer.

Order:
1. `level` descending
2. `xp` descending
3. `champion_count` descending
4. `match_win_count` descending
5. `joined_tournaments` descending
6. `ign` ascending

This keeps ranking deterministic and avoids UI-specific sorting drift.

## Data Scope
Leaderboard uses plugin-owned player registry + gamify stats only:
- IGN
- full name
- phone number
- level
- XP
- champion count
- match win/loss
- joined tournaments
- latest result
- last joined

No core customer data is used.

## Filters
- Date range:
  - `All Time`
  - `30 Days`
  - `90 Days`
  - `YTD`
  - leaderboard summary and ranking recalculate against the selected period
- `Champions only`
  - only players with `champion_count > 0`
- `Level 5+`
  - only players with `level >= 5`
- `Active 30d`
  - only players whose `last_joined_at` falls within the latest 30 days

Filter application stays in the Tournament service layer and is keyed in React Query, so page components remain presentation-focused.

## Boundary Notes
- Leaderboard remains inside Tournament plugin boundaries
- Sidebar/app shell remains manifest-driven
- No tournament engine changes
- No core RareBits business module changes

## Follow-Up Direction
- Add seasonal leaderboard snapshot if needed later
- Add public leaderboard only if public-safe scope is explicitly required
