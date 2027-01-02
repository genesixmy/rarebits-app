# Invoice database checks

For the Vault 4D.3 catalogue, stock and overlapping payment checks, see [the stock test guide](../../docs/vault-stock.md).
The same local PostgreSQL runner covers [the 4D.4 checkout races](../../docs/vault-checkout.md) using [the 4D.5 checkout migration](../../docs/vault-checkout-holds.md). Test expiry locally through the private sweeper. Scheduling is a separate staging operation.

For [4E orders and payment events](../../docs/vault-orders.md), add `vault-orders.mjs` to the Node tests. The race runner also tests concurrent payment and refund deliveries against migration 104. Run the Deno webhook tests separately.

Run these checks separately from `npm test`. The runner loads a schema-only export and then applies migrations 87 through 97 in memory. The fixture loads pgcrypto in the extensions schema to exercise catalog code generation. Use a schema baseline from before 87. It imports the actual sales and dashboard calculations from the repo. They execute the public schema's PostgreSQL functions, triggers and policies in a disposable PGlite database. No API client or database URL is used by the test. The two Auth identities and API grants are simulated. The checks exercise representative operations under two identities. They do not cover every RPC or deployed grant.

For [4F buyer identities](../../docs/vault-buyers.md), include `vault-buyers.mjs` and `vault-orders.mjs`. Run `reservation-race.mjs` separately for concurrent signups and claims. From the repository root run `node --test tests/vault-buyer.test.ts` for the simulated Auth boundary.

For [4I.2 domain registration](../../docs/vault-domains.md), run `seller-access.mjs` from the isolated lab. It applies migration 121 after 120 and tests rollback before loading it again. The `reservation-race.mjs` runner also calls `vault-address-race.mjs` in its disposable cluster. This second suite uses two fixture sellers after migration 105 with a simulated seller gate to isolate real lock contention. It requires a complete PostgreSQL installation including `share/postgres.bki` and pgcrypto. The test suffix is confined to the disposable databases.

## Reproduce locally

Use Node 24. Export a trusted **schema-only** copy of the development project's public schema to a private temporary folder. Do not commit the dump. The checked-in initial schema migration and production_dump.sql were empty at baseline. Neither can provision the original tables.

Run in PowerShell from the root of the development repo. Supply the path to the schema file when prompted. The schema should be plain PostgreSQL SQL from pg_dump using `--schema-only --schema=public --no-owner --no-privileges --no-comments`. Never supply a data backup.

```powershell
$schema = Read-Host 'Absolute path to trusted public schema SQL'
$lab = Join-Path ([IO.Path]::GetTempPath()) ('rarebit-db-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $lab -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath $schema -Destination (Join-Path $lab 'schema.sql') -ErrorAction Stop
$testScript = (Resolve-Path -LiteralPath tests/database/invoice-smoke.mjs -ErrorAction Stop).Path
npm.cmd install --prefix $lab --ignore-scripts --no-fund --no-audit @electric-sql/pglite@0.6.4
if ($LASTEXITCODE) { throw 'Temporary install failed' }
Push-Location -LiteralPath $lab -ErrorAction Stop
try {
  node --test --test-reporter=spec $testScript
  if ($LASTEXITCODE) { throw 'Database regression checks failed' }
} finally {
  Pop-Location
}
```

## Baseline on 26 December 2026

The linked development schema through migration 20260316000085 passed four checks. Duplicate payment was rejected, a RM10 adjustment brought the wallet to RM140, a one-unit return restored stock to four and the second user saw no records in the six tested tables. The original reversal and repayment checks failed before the migration.

| Step | Expected wallet / stock | Observed wallet / stock |
| --- | --- | --- |
| Start | RM100 / 5 | RM100 / 5 |
| Sell 2 units at RM25 | RM150 / 3 | RM150 / 3 |
| Reverse | RM100 / 5 | RM150 / 3 |
| Pay again | RM150 / 3 | RM200 / 1 |

The payment RPC records a sale linked by invoice_id and decrements quantity. In the exported schema, reverse_invoice_payment looks for a legacy transaction type and description, changes invoice status even when no matching payment is found, and does not increment quantity. The current invoice detail page defines a reversal handler but no call site was found in its rendered controls.

## Phase 2A results

All 24 checks passed against the schema through 20260316000085 with both migrations in memory. The same sample now returns to RM100 and five units after a reversal. Paying again leaves RM150 and three units. Deleting a finalized but unpaid invoice leaves stock unchanged.

- A sale includes a per-item stock snapshot. The reversal appends an outgoing adjustment linked to the exact sale, retaining both entries for wallet reconciliation. Manual lines do not create inventory. Released reservations are not re-created.
- Payments without stock snapshots, ambiguous or missing payments, insufficient funds, adjusted invoices and processed shipments require separate review. This migration does not alter historical balances.
- The local tests simulate Auth, run sequentially and do not test real PostgREST relationships. The separate integration run below used real Auth and API requests.
- The separate Tournament migration 20260316000086 was pending at baseline. Review the migration plan and exclude it from a core-only deployment. Do not run the local harness against any remote database.

## Shared project verification

On 26 December 2026 the linked database reached 131 migrations through 20261226000088. The local production build connected to the real API. Stock was seeded at 5 units with RM10 unit cost and RM25 unit price. The wallet opened at RM100. These figures are for synthetic users only.

| Event | Wallet | Stock | Dashboard net profit |
| --- | ---: | ---: | ---: |
| Pay for 2 units | RM150 | 3 | RM30 |
| Reverse | RM100 | 5 | RM0 |
| Pay again | RM150 | 3 | RM30 |
| Return 1 unit | RM125 | 4 | RM15 |
| RM10 goodwill adjustment | RM115 | 4 | RM5 |

- Edge drove login, payment, reversal, repayment and logout. The authenticated API handled fixture setup, return and goodwill adjustment. Reloaded Wallet, Inventory and Dashboard pages matched the database.
- Two concurrent requests for the same payment produced one success. The same held for reversal. A reversal after a return was rejected.
- Returns and adjustments point to the invoice via reference_id. Include those rows when reconciling the ledger. Verify that the refund type columns agree and that inventory_restocked is true only for a physical return.
- The initial real return uncovered a default that changed return to goodwill. The Dashboard subtracted RM25 twice and showed a loss of RM10. The retest after migration 88 showed RM15 profit.
- All temporary QA accounts were removed. Profiles and invoices returned to 10 and 75 respectively. No matching QA users, items or invoices remained.
- This exercise did not publish a frontend, test account recovery or validate the entire release checklist.

## Phase 2C account isolation and backups

Run `npm test` with Node 24 from the repo root. Include `supabase/functions/` in the checkout and build context. The browser imports the shared validation module. The Node test worker executes the TypeScript handlers with a simulated Deno entry point, in-memory Supabase responses and real ZIP handling. It never needs project keys. It tests account-specific drafts, legacy data cleanup, profile and inventory export, media ownership, replay, invalid archives, a disaster dry run and remapping to a separate account. Deno 2.9.10 also checked the three TypeScript entry points with the pinned Supabase SDK.

Separately run the PostgreSQL checks above. On 27 December 2026 all 27 passed. In the simulated authenticated role the second account could edit its own item. Reads, updates and deletes could not affect the first owner's clients, invoices, invoice lines, items, wallets, transactions or backup history. The engine rejected inserts under another owner for items and business snapshots.

The Edge checks use simulated API responses, so they cannot verify Storage policies, real service grants, network failures or atomic recovery. A restore spans multiple operations and can still stop partway through. Before release, use a disposable project to measure row counts, media coverage, wallet balance and stock before and after a restore. Repeat the same request and verify that counts stay unchanged. Keep a separate, verified recovery copy. Do not run a destructive test on the shared project.

## Phase 2D browser sales flow

Use the disposable folder from the database checks above with the trusted schema-only export. Run the following in a fresh PowerShell session at the root of a disposable copy of the application with dependencies installed, the same `$lab` value and Microsoft Edge available. The build regenerates `public/llms.txt` and `dist/`. The test uses ports 4217 and 54321 on loopback. Only the preview listens on a port. Playwright intercepts the simulated API requests and blocks other origins.

```powershell
$flow = (Resolve-Path -LiteralPath tests/database/sales-flow.mjs -ErrorAction Stop).Path
npm.cmd install --prefix $lab --ignore-scripts --no-fund --no-audit @electric-sql/pglite@0.6.4 playwright-core@1.56.1
if ($LASTEXITCODE) { throw 'Temporary install failed' }
$env:VITE_SUPABASE_URL = 'http://127.0.0.1:54321'
$env:VITE_SUPABASE_ANON_KEY = 'sb_publishable_local_test_only'
npm.cmd run build
if ($LASTEXITCODE) { throw 'Test build failed' }
Push-Location -LiteralPath $lab -ErrorAction Stop
try {
  node $flow
  if ($LASTEXITCODE) { throw 'Browser flow failed' }
} finally {
  Pop-Location
}
```

The browser checks direct visits and refreshes of `/cat/` and `/c/` using synthetic public catalog responses before login. Vite preview serves the routes locally. Run `npm run check:security` after building to check the packaged rewrite file. Only a hosted test can confirm server rules.

The paid invoice check verifies a nonblank 384-pixel PNG, a missing logo, QR generation, cancellation of file sharing and an identical manual download. A mobile viewport also exercises retry after a simulated PNG failure. Native sharing and a physical printer require a device test.

The browser uses Kuala Lumpur time at 01:30 to test the calendar date around midnight. Auth, PostgREST responses and optional lookups are simulated. The PostgreSQL functions, triggers, payment ledger and stock changes run in memory. No linked project, account keys or customer records are required. The scenario starts with RM100 and two units costing RM10 each.

| Action | Stock | Wallet | Invoice total | Ledger rows |
| --- | ---: | ---: | ---: | ---: |
| Save and finalize two units at RM25 | 2 | RM100 | RM50 | 0 |
| Pay | 0 | RM150 | RM50 | 1 |
| Reverse | 2 | RM100 | RM50 | 2 |
| Pay again | 0 | RM150 | RM50 | 3 |
| Adjust by RM5 | 0 | RM145 | RM45 | 4 |
| Return one unit | 1 | RM120 | RM20 | 5 |
| Return the remaining unit | 2 | RM100 | RM0 | 6 |

After the last return, item revenue is RM5 before the RM5 adjustment. Net profit and final collection are both zero. Check these figures separately when comparing Sales, Dashboard and Wallet. The database generates invoice numbers and transaction dates using its own clock. Verify the business timezone and month boundaries on an isolated Supabase project before release.

## Phase 3B mobile pilot

Repeat the [browser setup](#phase-2d-browser-sales-flow) above with `tests/database/pilot-flow.mjs` in place of `tests/database/sales-flow.mjs`. Use the same loopback build. The second preview uses port 4218. The test opens an emulated 390 × 844 touch viewport in Edge. It verifies valid and expired invoice links before login, a saved reminder after refresh, receipt preview, filtered ZIP contents and manifest, individual download bytes and logout across refresh. Auth, Storage and API responses use local fixtures. Test hosted links and real mobile downloads separately.

## Phase 3A backup recovery

Use the same temporary folder, schema-only export and PGlite installation as the database checks. Run from the root of the application with Node 24 and the application dependencies installed.

```powershell
$restore = (Resolve-Path tests/database/backup-restore.mjs).Path
$invoice = (Resolve-Path tests/database/invoice-smoke.mjs).Path
Push-Location -LiteralPath $lab -ErrorAction Stop
try {
  node --test --test-concurrency=1 --test-reporter=spec $restore $invoice
  if ($LASTEXITCODE) { throw 'Database or recovery checks failed' }
} finally {
  Pop-Location
}
```

The test pays a RM50 invoice, exports a ZIP using the project handler and restores it into an empty synthetic account. It verifies a dry run, a single upload to simulated Storage, repeat request handling, linked client, invoice, item, wallet and transaction rows. It then reverses the restored payment as the target account and confirms the original account still has three units and RM150. The restored account ends with five units and RM100.

PostgreSQL executes the schema, triggers, payment functions and restore locks. A local adapter implements the limited query methods used by the handlers. The restore runs with elevated local permissions. This cannot validate deployed grants, real credentials, stored media or the network. A data-only export lacks the media manifest required for recovery.

## Phase 3C reconciliation

Run `npm test`, the two PostgreSQL scripts and both browser flows above. The browser checks an individual statement as well as the balance. A posting dated 31 January and recorded on 1 February must appear only in the January CSV. The simulated API and local database cannot verify hosted Auth, PostgREST or live settings.

- The database test changes only its transaction's session timezone to force a date different from Malaysia. Check invoice number, payment, reversal, repayment, goodwill, return and manual balance adjustment against the Kuala Lumpur date. Confirm the session timezone is unchanged after each function returns.
- The multi-wallet test starts with RM110.25 in two Business wallets and RM800 in a Personal wallet. Payment brings Business to RM160.25. Reversal restores RM110.25. Personal stays unchanged.
- Wallet reports use the filtered transaction ledger. The older SQL reporting functions group by record creation time and remain unchanged. The application no longer substitutes those results when a filter matches zero rows.
- Migration `20261227000089_malaysia_invoice_dates.sql` sets the timezone for six functions and the default invoice date. It neither backfills historical dates nor changes the global timezone. Before deployment, compare the target function definitions, grants and existing settings against a private backup. Test on a separate project and deploy only the reviewed migration. Do not include pending Tournament migrations. If rollback is required, restore those specific settings and the prior column default from the backup. Review new postings separately.

## Phase 3D recovery

Use the same Phase 3A command and trusted schema-only file. The recovery suite imports the actual export and restore handlers, simulates Storage and Auth and runs against disposable PostgreSQL. Each scenario resets its synthetic tables. Never point the adapter at a persistent database.

- A paid invoice survives preview, restore and replay. Its stock row points to the new invoice. Reversing the new payment leaves the source unchanged.
- A partial return and goodwill refund link to the target's ledger entries. Stock ends at four and the wallet at RM120. A PDF receipt follows the new transaction ID. The completed occurrence points to the target reminder.
- A full export without media completes without an upload. An out-of-account receipt blocks recovery. A funded single wallet is treated as non-empty.
- A simulated receipt upload failure leaves the target's RM35 and business records intact even when replacement was requested. Two overlapping requests yield one success and one HTTP 409. Check that no active lock remains.

The mobile browser flow uses an intercepted function response to test the two-step dialog. It validates that changing the replacement option discards approval and requires a new review. The first request sets `dry_run=true`. The data-changing request is sent only after a separate confirmation. A matching server responds with `recovery_version=2` on review. Follow the [hosted rehearsal](../../docs/operations/PRODUCTION_GO_LIVE_SIGNOFF.md#phase-3d-recovery-rehearsal) before relying on the release.

## Phase 3E owner workflows

Run the sales and pilot browser scripts above against the same clean build with the loopback API. The pilot uses Edge at 390 × 844 with touch emulation. It intercepts API requests and uses synthetic data. It does not test a physical phone, deployed Supabase policies, real customer records or a physical printer.

- In the mobile pilot, fail the sales lines and Dashboard expense requests in turn. Confirm the error replaces zero totals, restore the endpoint and retry. Repeat for customer statistics and reminders.
- Use 11 customers with a RM50 purchase and RM20 partial return. Confirm RM30 remains, search by email from page two, check a missing result, clear the search and switch to 50 rows. The page should fit the viewport.
- In the sales flow, verify Dashboard shipping after a walk-in sale, reset the filter and check the same invoice as a courier order in a rolled-back local transaction. A search with no matches must not mark pending orders complete. Reconcile stock, wallet, sales and profit through payment reversal, repayment, goodwill and stock returns.
- For release, repeat with real authentication, two isolated accounts and an actual mobile device. Verify customer edits, reminder history, receipt files and public links. Record genuine operating days separately in the [pilot log](../../docs/operations/SMOKE_TEST_10DAY_LOG.md).

## Phase 3G.1 reservations

Run the invoice and recovery suites above. Check that walk-in payments use free units only, a matching client can use their own holds, and a reversal restores the consumed quantities once. Recovery tests reverse the same payment in two isolated accounts. The editor checks the original stock and reservations under a lock and saves the item and reservation changes together. Media and tags remain separate operations.

For overlapping transactions, put a full PostgreSQL installation with pgcrypto, initdb, pg_ctl and psql on PATH. Use the same private $lab with a trusted schema-only file and PGlite as above. The runner creates a temporary cluster with a random password on loopback, waits for real lock contention and stops the cluster on exit.

```powershell
$race = (Resolve-Path -LiteralPath tests/database/reservation-race.mjs).Path
Push-Location -LiteralPath $lab -ErrorAction Stop
try {
  node $race
  if ($LASTEXITCODE) { throw 'Reservation concurrency checks failed' }
} finally {
  Pop-Location
}
```

Expect one successful reservation for the last unit, a rejected payment when a competing reservation wins, and one wallet credit for two competing payments. No existing database connection is used.

### Staging recovery after migration 127 (4L.4)

From the RareBits root, use Node 24 with the locked dependencies, PostgreSQL 18 tools on PATH (`initdb`, `pg_ctl`, `psql`, `pg_restore`, pgcrypto), Edge and the private Playwright lab above. Set `$snapshot` to the approved staging backup directory outside Git. Keep temporary files in a private folder. Use only a trusted, operator-created archive. A dump can execute SQL, and a checksum alone cannot establish its origin.

```powershell
node tests/database/vault-recovery.mjs --trusted-staging $snapshot $lab
if ($LASTEXITCODE) { throw 'Review staging recovery' }
```

The runner starts a disposable loopback cluster with a random password. It checks file hashes, decodes local images in an offline browser context, inspects PDF pages and tests synthetic sessions and gallery access. It stops the cluster and removes its own work directory. Review warnings even on exit 0. The [operator notes](../../docs/operations/VAULT_4L4_RECOVERY.md) describe the private input format, staging exceptions and pending managed-service checks. Never run the fixture SQL on a linked database.

### Staging upgrade rehearsal (4L.1)

From the same private schema lab, run `node --test <repo>/tests/database/vault-upgrade.mjs` with the absolute repository path. The PGlite test uses synthetic data and requires no archive or external service. It creates an order before migration 121, verifies the preflight, tests missing and incorrect store selection and rollback, then applies 121–127. The historical shop must accept a delayed refund exactly once with new sandbox payments disabled.

The [staging rehearsal report](../../docs/operations/VAULT_4L1_STAGING.md) covers the separate local restore. Never use the synthetic fixture setup on a linked project.

### Four-shop recovery (4L)

Use the same isolated lab and PostgreSQL installation as the concurrency checks. Include compatible `pg_dump` and `pg_restore` binaries on PATH. In the PowerShell block above, replace `node $race` with `node $race --recovery`. This runs the four-shop scenario below, saves a custom-format dump after reconciliation and restores it into a fresh database in the disposable cluster.

The runner compares fixture rows in public, rarebits_internal, auth and storage. It then checks shop isolation, buyer histories, duplicate deliveries and the [aggregate SQL report](../../tools/vault-reconciliation.sql). A one-sen change inside a rolled-back transaction must trigger the refund and invoice counters. The cluster shares roles and simulates Auth and Storage. Test role provisioning, actual sign-in and media recovery separately.

### Four-shop concurrency (4I.7)

Use the same private schema lab and PostgreSQL prerequisites. Run from the repository root with `$lab` set as above.

```powershell
$race = (Resolve-Path -LiteralPath tests/database/reservation-race.mjs).Path
Push-Location -LiteralPath $lab -ErrorAction Stop
try {
  node $race --shops
  if ($LASTEXITCODE) { throw 'Shop concurrency checks failed' }
} finally {
  Pop-Location
}
```

The disposable cluster uses the seller test fixture through migration 127. Four transactions must hold independent shop reservations at the same time. The runner observes blocked contenders before releasing the holders. The same barrier checks confirmations, three synthetic sales alongside one cancellation, duplicate events, refunds and invoice number generation. Each seller session sees its own stock, ledger and invoice totals. Each buyer history must match the corresponding seller order. No external provider is called.

Expected net sales in sen are 3100, 5700, 0 and 0. There must be no remaining holds. The last test adds isolated drafts to check that same-owner writers wait for one another while different owners generate numbers concurrently. A separate number preview does not guarantee a later insert can claim that number.

Rehearse in staging before rollout. Back up the prior functions and affected tables. Check for existing overbooked items and mismatches between active holds and counters before deployment. Pause writes, apply 93, 94 and 95 in order after the reviewed core migrations through 92, update restore-full-backup-to-account and deploy the matching frontend together. Exclude pending Tournament migrations. Verify a reserved item edit, walk-in sale, matched payment, reversal and recovery before resuming writes. The new form requires save_item_with_reservations. Older payments lack reservation snapshots and cannot recreate consumed holds automatically. For rollback pause writes again, revert the UI and handler, restore the prior payment functions, remove the new triggers and functions, and reconcile any intervening payments separately.

## Phase 3G.4 sold inventory

Run the invoice and browser suites above. Confirm a manually sold item with a positive historical quantity has zero available units on its card and in the editor. The sale button must be disabled. The public catalog must hide it when filtered to available stock and report zero when unfiltered. Both draft RPCs must reject the item. A previously prepared invoice must fail payment without changing stock or the ledger.

Migration 94 changes the quantity read in four routines after 93. Check their prior definitions, grants, timezone settings and security attributes before rollout. Unexpected source expressions stop the migration. Keep a private copy of all four definitions for rollback. Rehearsal on staging used the public catalog RPC and an authenticated test owner in a rolled-back transaction. The internal catalog helper stays private.

Historical stock corrections are separate from the migration. A positive quantity with sold status may reflect old manual-sale history. Never bulk-reset flagged rows. Verify the owner, actual stock and holds, take a private snapshot, compare before and after, and stop on unrelated changes.

## Phase 3G.5 inventory SKUs

Run `inventory-sku.mjs` and `inventory-readiness.mjs` alongside the invoice and recovery suites with the same private schema lab. The readiness test uses the pre-95 schema to allow duplicate examples. Repeat the sales browser flow and `reservation-race.mjs` for real lock contention.

- A blank authenticated insert allocates an owner-specific code. A manual code is trimmed and uppercased. Existing blank rows keep their state until explicitly assigned. Test collisions against sold stock, another owner, parallel inserts and a stale editor.
- Use `inventory_sku_batch` with one to 100 distinct item IDs. Pass null confirmation to preview. Return the exact JSON plan for confirmation. A different plan must roll back all writes, including counter changes. Confirm that unrelated inventory fields, reservations and wallet entries are unchanged.
- The generated number is tracked per owner in the non-exposed schema `rarebits_internal`. Include that schema in infrastructure backups. Account ZIPs preserve item codes. They do not include counter history. The allocator skips codes still occupied after a restore. Deleting an item or replacing a code releases the old string for manual entry. Use the item UUID for future external links.
- On staging, real Auth and PostgREST verified concurrent auto assignment, manual collisions, separate owners and stale preview rejection. A 20-item transaction preserved all non-SKU fields and was rolled back. No automatic backfill ran.

## Phase 3G.6A product groups

Use the same private schema lab for `product-groups.mjs`, `inventory-sku.mjs`, `inventory-readiness.mjs`, `backup-restore.mjs` and `invoice-smoke.mjs`. Run `reservation-race.mjs` separately against its disposable local PostgreSQL cluster.

- Check that 20 explicit combinations yield 20 item IDs and SKUs. Try a duplicate combination, a duplicate SKU and a missing attribute. Each rejected call must leave the entire group unsaved. Race two inserts of the same combination and an attribute rename against the first link.
- Check owner isolation, anonymous denial and cross-owner references. Unlink one item, then delete the group. Compare inventory, holds, invoice lines, postings and wallets. Reverse the payment independently.
- Restore a pre-group ZIP to an empty account. Reject replacement of a grouped account from an archive lacking group tables. Recover both galleries with the current handlers, verify remapped IDs, preserve arbitrary attribute labels and replay without duplication.
- On 28 December 2026 the staging migration preserved the existing items, reservations, invoices, transactions and wallets. Two synthetic accounts exercised authenticated registration, duplicate rollback, isolation, a ZIP with media, dry run and restore without replacement. The restored 20 SKUs, prices, reserved quantity and group links matched. Both shared and individual image bytes matched after download. The tested staging functions were export v2 and account restore v4 with JWT verification enabled.

## Phase 3G.6D existing items

Apply migration 97 after 96. Run `product-groups.mjs` and `reservation-race.mjs` in the private schema lab and `sales-flow.mjs` against the isolated test build. Exercise both new group creation and appending under authenticated RLS.

- Compare items, media, reservations, invoices, invoice lines, transactions and wallets before and after grouping. Reverse an earlier payment and check the same item and wallet IDs.
- Reject stale previews, foreign or missing items, duplicate combinations and concurrent grouping of the same item. No empty group may survive rejection. Check anonymous denial.
- Verify selection across searches, preview before submission and matching the original item by its new attribute. A lost response requires an inventory refresh before retry.

## Phase 3G.6E variant sales and recovery

Run `sales-flow.mjs` with the local build and `backup-restore.mjs` with the isolated database fixture. Repeat `pilot-flow.mjs` and `reservation-race.mjs` separately. Do not point these tests at live data.

- Use two same-name variants on one RM50 invoice. Filter by SKU between selections, then identify the second return option by its displayed code and verify its invoice line ID. Confirm only its unit returns to inventory. Reopen inventory and check sold and available badges, the grouped balance and RM25 remaining on the invoice.
- Group a previously paid item with an untouched sibling. Return one unit, export, preview, recover to a separate account and replay. Check that the return, wallet posting and reservation point to the correct records with fresh IDs. Complete the return only on the recovery account and verify the source is unchanged.

## Phase 4B avatar access

Run [avatar-policies.sql](avatar-policies.sql) after migration 98 to check bucket visibility and policy scope. The local public-schema fixture omits Supabase Storage. Use isolated staging accounts for upload checks.

1. Create a fresh image name using the profile format `<owner UUID>-<timestamp>.png`. Anonymous upload, a different owner and a prefix without a separator must fail.
2. Verify the owner can upload that file and a file under `<owner UUID>/`. Read back the public avatar without a session.
3. Remove only the test images. Confirm the private receipt bucket remains private. Retain existing policies on other buckets.
