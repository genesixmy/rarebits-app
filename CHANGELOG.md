# RareBits changelog

## Maintenance after 0.2.0 — 28 December 2026

- Limit avatar uploads to authenticated owners. Existing public avatar links continue to work. See the [Storage checks](tests/database/README.md#phase-4b-avatar-access).
- Group development notes, operations guides and historical SQL in the [documentation index](docs/README.md).

## 0.2.0 candidate — 28 December 2026

This candidate includes the unreleased 0.1.3 work below. Production remains on 0.1.2.

- Register product variants together or link existing items after a preview. Each variant keeps its own stock, SKU, reservations and sales history. Filter grouped inventory and switch to the individual view when needed.
- Identify same-name items by SKU when selling several variants on one invoice or returning a specific line. Keep the selling price when reserving or releasing stock. Distinguish partial holds from fully reserved items and block resale of sold stock.
- Protect customer holds during payment and restore them on eligible reversals. Include product groups and links in backup and recovery.
- Share a paginated A4 invoice PDF via WhatsApp or download it privately. Keep the payment status below the invoice number. Paperang remains a separate receipt option.

See the [release evidence](docs/operations/PRODUCTION_RELEASE_MANIFEST.md#phase-3g8-release-candidate-020) and [production checklist](docs/operations/PRODUCTION_GO_LIVE_SIGNOFF.md#core-production-hold) before deployment.

## 0.1.3 candidate — Phase 3F

- Limit direct profile reads to the owner and check the signed-in owner on core invoice, reservation and wallet operations. Keep shared catalog and spectator links available.
- Keep invoice numbers unique within each account. Different owners can start the same day with the same number.
- Return the correct allowed origin on restore responses. Reuse a matching empty signup wallet during recovery. Stop if its balance changes before the write.
- Include the Phase 3C–3E changes below, clearer shipping status for walk-ins, report retries, customer search fixes and account-specific plugin switches. Disabling management leaves published spectator links available.
- Pending production migrations and function deployment are documented in the [release checklist](docs/operations/PRODUCTION_GO_LIVE_SIGNOFF.md#core-production-hold).

## Phase 3D

- Include private Wallet receipts, reminders and completed or skipped occurrences, media asset rows and legacy refund records in backup exports. Keep backups private. A ZIP containing no media is valid when the full export explicitly reports zero files and no media errors.
- Map the destination IDs before restoring related records. Restore invoices before linked stock and transactions before refund records. Preserve the ability to reverse a restored payment.
- Review the target account, record count and planned uploads before confirming a disaster restore. Changing the replacement option invalidates the plan. A failed media upload now stops database replacement.
- The new review step requires the matching server functions. See [local recovery checks](tests/database/README.md#phase-3d-recovery) and the [hosted checklist](docs/operations/PRODUCTION_GO_LIVE_SIGNOFF.md#phase-3d-recovery-rehearsal).

## Phase 3C

- Reset page scroll on navigation and browser Back, including mobile navigation.
- Use the Malaysian business day for new item, invoice, transaction and transfer dates. A new manual balance adjustment posts immediately. Use the posting date for Wallet charts, statements and exports. Keep the recording timestamp in a separate CSV column.
- Sum all Business wallets on the Dashboard and use the same 30 calendar days for sales and expenses. Keep empty receipt filters empty and exclude out-of-scope transfer legs from Wallet charts. Fetch the ledger in ordered pages.
- Migration 89 passed local and staging verification. It needs a separate deployment for server-generated dates. Existing rows retain their stored dates. See the [test notes](tests/database/README.md#phase-3c-reconciliation).

## 0.1.2 - 2026-12-27

- Download individual Wallet receipts directly from the wallet, account and receipt views. Check for empty files and HTML errors before saving a receipt or adding it to a ZIP.
- Block root ZIP files and the root trash directory on Hostinger. Request security headers and revalidation of the HTML entry point. See the [deployment checklist](docs/operations/PRODUCTION_GO_LIVE_SIGNOFF.md).
- Add a read-only comparison of the hosted app with a local release ZIP and a [mobile browser check](tests/database/README.md#phase-3b-mobile-pilot) for invoice links, reminders, receipts and logout.

## 0.1.1 - 2026-12-27

- Ship a Hostinger rewrite file for direct catalog, invoice and application URLs. Preserve real files and directories. Verify that the host publishes the hidden file or configures equivalent rules.
- Generate a 384-pixel PNG for Paperang on desktop and mobile. Preview the image and allow repeat downloads or file sharing. Keep the preview available after share cancellation and show a retry action on render errors.
- Check direct catalog links before login and Paperang downloads in the [browser flow](tests/database/README.md#phase-2d-browser-sales-flow).

## 0.1.0 - 2026-12-27

### Phase 3A - Owner pilot preparation

- Show the package version under RareBits Bisness on the sidebar. Local development also shows a Dev suffix.
- Load page modules on demand and cache the React, Supabase and animation libraries separately. Initial HTML requests about 845 kB of JavaScript including preloads, down from 2,154 kB in the clean Phase 2D build. Navigating loads additional page modules.
- Default to full backups with the media manifest. Identify data-only exports separately because the recovery workflow requires a manifest.
- Translate the item IDs used as keys in payment stock snapshots when restoring to a new account. The PostgreSQL test verifies reversal after recovery. This fix requires a separate deployment of the restore Edge Function and does not rewrite previous restores.
- See [pilot checks](docs/operations/PRODUCTION_GO_LIVE_SIGNOFF.md) for hosting, daily checks and recovery readiness.

### Phase 2D - Core sales workflow

- Keep the outgoing route on its own page during transitions. A quantity changed as the invoice opened could reset before saving. Quick sales now fetch current stock and disable saving while checking availability.
- Use browser calendar dates for new items and invoices. Cap suggested returns at the remaining invoice balance after adjustments or earlier returns.
- Include fees and shipping on fully returned invoices in Sales. Show the adjustment alongside item revenue in Sales and Dashboard. CSV item totals use the same amount after goodwill as the table.
- See the [local browser scenario](tests/database/README.md#phase-2d-browser-sales-flow) for stock, payment reversal, repayment, price adjustment and return checks. No live deployment or data change in this phase.

### Phase 2C - Account isolation and recovery safeguards

- The signed-in account owns its query cache, open forms and backup status. The editor now stores just the item ID and reloads current inventory. Logging out no longer clears unrelated browser storage.
- Profile password fields stay in memory. On startup the app strips sensitive fields from older RareBits profile drafts in this browser and ignores unowned editor snapshots. This does not remove copies in other browsers or previous logs.
- The backup export filters profiles by ID and uses the caller's storage permissions. Local restore functions restrict table mappings, profile fields and media paths. A dry run skips customer seeding. A destructive restore needs explicit confirmation and checks core table coverage and media before deletion.
- Development verification used two simulated accounts. See [database and backup checks](tests/database/README.md#phase-2c-account-isolation-and-backups). No live data was restored and the Edge Functions have not been deployed.

### Phase 2B - Frontend security and dependencies

- The npm audit baseline was 29 findings, including 3 critical. After a clean install, the full audit and the production-only audit both returned zero on 27 December 2026. This result covers known npm advisories at the time of the checks.
- Upgraded Vite to 8.4.6, its React plugin to 6.4.0, React Router DOM to 7.18.8, PostCSS to 8.5.35 and the Supabase CLI to 2.122.1. The lockfile resolves cross-spawn to 7.1.2. React 18 and the Supabase browser SDK are unchanged.
- Development and preview now use 127.0.0.1 on port 3000, require a free port, disable CORS and block framing. Run them separately. The Vite configuration no longer loads the Horizons editor, forwards error details, patches fetch or injects a template banner. Hosted response headers still depend on Hostinger.
- Production builds check environment values before bundling. Keep the public Supabase settings available during the build. Additional .env variants are ignored by Git. Security lint and checks on the generated HTML now run in the release guardrail.
- Verified a clean install, 13 application tests, security lint, generated HTML and two builds with and without local pending work. Simulated Edge checks covered authentication, inventory and invoice reversal. The production JavaScript bundle still exceeds Vite's warning threshold. No deployment or database change was made.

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
