# Invoice database checks

Run these checks separately from `npm test`. The runner loads a schema-only export and then applies `20261226000087_invoice_payment_integrity.sql` in memory. It imports the actual sales and dashboard calculations from the repo. They execute the public schema's PostgreSQL functions, triggers and policies in a disposable PGlite database. No API client or database URL is used by the test. The two Auth identities and API grants are simulated. The read test covers ordinary SELECTs on six tables, not every RPC or cross-account operation.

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

All 22 checks passed against the schema through 20260316000085 with the new migration in memory. The same sample now returns to RM100 and five units after a reversal. Paying again leaves RM150 and three units. Deleting a finalized but unpaid invoice leaves stock unchanged.

- A sale includes a per-item stock snapshot. The reversal appends an outgoing adjustment linked to the exact sale, retaining both entries for wallet reconciliation. Manual lines do not create inventory. Released reservations are not re-created.
- Payments without stock snapshots, ambiguous or missing payments, insufficient funds, adjusted invoices and processed shipments require separate review. This migration does not alter historical balances.
- Check real API permissions and concurrent sessions in staging. The local tests simulate Auth, run sequentially and do not test real PostgREST relationships.
- The separate Tournament migration 20260316000086 was pending at baseline. Review the migration plan and exclude it from a core-only deployment. Do not run the local harness against any remote database.
