# RareBits changelog

## Unreleased - 2026-12-26

### Phase 2A - Invoice, wallet and stock

- Added a local migration to lock payment operations, record stock deductions, reverse an unadjusted payment into its original wallet and prevent deletion of invoices with financial history. Ordinary unpaid invoice deletion no longer restocks unsold items.
- Added a confirmation action for eligible payments with stock snapshots. Invoice transactions are protected from deletion in the wallet list. Payment, reversal, refund and return now refresh cached invoice, wallet, stock and dashboard data together.
- Verified 9 application checks, 22 isolated database checks and browser navigation with simulated responses. Server changes have not been deployed. See [database verification](tests/database/README.md).

### Phase 1 - Baseline

- Started local integration on develop from 3aef331f. Simulating a merge of origin/main at 7965e540 produced the same committed tree. The two later commits on the previous remote development branch were excluded pending review.
- Fixed the Windows build command so Vite runs after the metadata generator. Node now detects the generator entry point with a file URL.
- Added npm test for six invoice fee and shipping cases and npm run check:env for browser configuration. Both run in the release guardrail.
- Changed logout to let Supabase read the stored session before clearing browser data. Users receive a warning if server logout fails.

### Baseline observations

- Supabase history matched 129 local versions through 20260316000085. Only 20260316000086 (Tournament group stage) was pending in the dry run. Public schema lint passed. No migrations were applied.
- npm audit reported 29 findings in total, including 14 with development dependencies omitted. The latter included one critical finding in cross-spawn. These counts reflect the audit date and do not establish runtime exposure.
- Browser checks used simulated Supabase responses. Live account isolation, live transactions and disaster recovery remain unverified.
