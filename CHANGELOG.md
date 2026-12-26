# RareBits changelog

## Unreleased - 2026-12-27

### Inventory after an invoice sale

- Inventory cards, filters and the edit form show Terjual when invoice sales exhaust stock. Zero stock without sale evidence shows Stok habis. Fully reserved units remain distinct from sold units.
- Editing an exhausted item preserves zero stock and keeps invoice sales out of the manual wallet flow. Consumed reservations no longer block saving the item.
- The local build and 13 application tests passed. Edge checks with simulated responses covered ordinary sales, consumed reservations, partial sales, restocking and the update payload. No live data was changed.

## Unreleased - 2026-12-26

### Phase 2A.1 - Shared Supabase project, 26 December 2026

- Applied 20261226000087 and 20261226000088 to the project used by both development and app.genesix.my. The SQL lint check passed. Tournament migration 20260316000086 remains unapplied. Future CLI plans must account for this older pending migration.
- Verified two encrypted local archives of public and supabase_migrations with pg_restore, one before each change. They exclude Auth and Storage. No database restore was attempted.
- Migration 88 removes the secondary default that overrode explicit refund_type values. The CLI warned that SET LOCAL ran outside a transaction and the optional lock timeout did not apply. The resulting column defaults and refund records were verified. No historical rows were rewritten.
- The local frontend now recognises older physical returns using inventory evidence. No GitHub push or Hostinger deployment was performed. The frontend served by Hostinger is still the prior build.
- Local checks passed for 10 application tests and 24 database cases. The live integration run used the local production build, Edge and temporary authenticated users. Read [verification details](tests/database/README.md#shared-project-verification).

### Phase 2A - Invoice, wallet and stock

- Added a local migration to lock payment operations, record stock deductions, reverse an unadjusted payment into its original wallet and prevent deletion of invoices with financial history. Ordinary unpaid invoice deletion no longer restocks unsold items.
- Added a confirmation action for eligible payments with stock snapshots. Invoice transactions are protected from deletion in the wallet list. Payment, reversal, refund and return now refresh cached invoice, wallet, stock and dashboard data together.
- Verified 9 application checks, 22 isolated database checks and browser navigation with simulated responses. At this stage the changes were local only. See [database verification](tests/database/README.md).

### Phase 1 - Baseline

- Started local integration on develop from 3aef331f. Simulating a merge of origin/main at 7965e540 produced the same committed tree. The two later commits on the previous remote development branch were excluded pending review.
- Fixed the Windows build command so Vite runs after the metadata generator. Node now detects the generator entry point with a file URL.
- Added npm test for six invoice fee and shipping cases and npm run check:env for browser configuration. Both run in the release guardrail.
- Changed logout to let Supabase read the stored session before clearing browser data. Users receive a warning if server logout fails.

### Baseline observations

- Supabase history matched 129 local versions through 20260316000085. Only 20260316000086 (Tournament group stage) was pending in the dry run. Public schema lint passed. No migrations were applied.
- npm audit reported 29 findings in total, including 14 with development dependencies omitted. The latter included one critical finding in cross-spawn. These counts reflect the audit date and do not establish runtime exposure.
- Browser checks used simulated Supabase responses. Live transaction testing followed in Phase 2A.1. Live cross-account isolation and disaster recovery remain unverified.
