# Invoice database checks

Run these checks separately from `npm test`. They execute the public schema's PostgreSQL functions, triggers and policies in a disposable PGlite database. No API client or database URL is used by the test. The two Auth identities and API grants are simulated. The read test covers ordinary SELECTs on six tables, not every RPC or cross-account operation.

## Reproduce locally

Use Node 24. Export a trusted **schema-only** copy of the development project's public schema to a private temporary folder. Do not commit the dump. The checked-in initial schema migration and production_dump.sql were empty at baseline. Neither can provision the original tables.

Run in PowerShell from the root of the development repo. Supply the path to the schema file when prompted. The schema should be plain PostgreSQL SQL from pg_dump using `--schema-only --schema=public --no-owner --no-privileges --no-comments`. Never supply a data backup.

```powershell
$schema = Read-Host 'Absolute path to trusted public schema SQL'
$lab = Join-Path ([IO.Path]::GetTempPath()) ('rarebit-db-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $lab -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath $schema -Destination (Join-Path $lab 'schema.sql') -ErrorAction Stop
Copy-Item -LiteralPath tests/database/invoice-smoke.mjs -Destination $lab -ErrorAction Stop
npm.cmd install --prefix $lab --ignore-scripts --no-fund --no-audit @electric-sql/pglite@0.6.4
if ($LASTEXITCODE) { throw 'Temporary install failed' }
Push-Location -LiteralPath $lab -ErrorAction Stop
try {
  node --test --test-reporter=spec invoice-smoke.mjs
  if ($LASTEXITCODE) { throw 'Database regression checks failed' }
} finally {
  Pop-Location
}
```

## Baseline on 26 December 2026

The linked development schema through migration 20260316000085 passed four checks. Duplicate payment was rejected, a RM10 adjustment brought the wallet to RM140, a one-unit return restored stock to four and the second user saw no records in the six tested tables. The last two checks deliberately assert the correct business outcome and currently fail.

| Step | Expected wallet / stock | Observed wallet / stock |
| --- | --- | --- |
| Start | RM100 / 5 | RM100 / 5 |
| Sell 2 units at RM25 | RM150 / 3 | RM150 / 3 |
| Reverse | RM100 / 5 | RM150 / 3 |
| Pay again | RM150 / 3 | RM200 / 1 |

The payment RPC records a sale linked by invoice_id and decrements quantity. In the exported schema, reverse_invoice_payment looks for a legacy transaction type and description, changes invoice status even when no matching payment is found, and does not increment quantity. The current invoice detail page defines a reversal handler but no call site was found in its rendered controls.

Keep release blocked on these checks. Confirm intended behaviour for returns, adjustments, fees, shipments and wallet history before changing the RPC. Do not apply SQL from the local harness to a shared database.
