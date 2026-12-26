# Invoice database checks

Run these checks separately from `npm test`. The runner loads a schema-only export and then applies migrations 87 and 88 in memory. It imports the actual sales and dashboard calculations from the repo. They execute the public schema's PostgreSQL functions, triggers and policies in a disposable PGlite database. No API client or database URL is used by the test. The two Auth identities and API grants are simulated. The read test covers ordinary SELECTs on six tables, not every RPC or cross-account operation.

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
