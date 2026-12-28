# Production Go-Live Signoff Checklist

Date: __________  
Owner: __________

## Core production hold

Review the [0.2.0 preflight](PRODUCTION_RELEASE_MANIFEST.md#phase-3g8-release-candidate-020). Use a fresh archive from the approved release commit. Verify every SQL file from 89 through 97 matches the Git blob byte for byte before applying it. Stop if line endings differ. The Windows checkout used for earlier development may still contain CRLF.

Staging passed the [recorded rehearsal](PRODUCTION_RELEASE_MANIFEST.md#phase-3f-staging-evidence-27-december-2026). The [reservation rehearsal](PRODUCTION_RELEASE_MANIFEST.md#phase-3g2-staging-evidence-28-december-2026) adds migration 93 and a matching account restore handler. Keep production changes separate from staging.

1. Confirm the live target and an approved maintenance window. Obtain a current private database and Storage backup, including receipts. The local rollback folder under `build/private/phase-3f-20261227-058cd850` contains the previous three function sources, SQL definitions and access settings only. Keep the verified 0.1.2 ZIP and a separate copy of live files and hidden rules. Never upload the rollback folder to the website.
2. Compare migration history with the full development checkout. Some applied migrations through 85 exist outside Git. Avoid a blanket push or migration history repair. Verify 86 remains excluded. Use only reviewed migrations 89 (Malaysia dates), 90 (private profiles), 91 (owner checks) and 92 (invoice numbers) before 93 (reservation integrity) and 94 (sold-stock protection). Review the exact 27 signatures and existing grants before applying 91. Stop on unexpected differences. Verify the resulting version records and repeat SQL lint.
   - Before 93, pause inventory and payment writes and keep them paused through the matching frontend and function rollout. Compare reservation sums with item counters, physical stock and sold status. Review legacy counters separately. Stop on mismatches. Verify the grant and owner filter for `get_user_tags()` and deny anonymous access to the new save RPC. Older payments do not contain reservation snapshots.
   - Apply 94 after 93. Follow the [sold stock checks](../../tests/database/README.md#phase-3g4-sold-inventory) for both draft overloads, payment and public catalog. Confirm grants and function settings are unchanged.
   - Before 95, run the [read-only SKU audit](../../tools/inventory-readiness.sql) and resolve normalized duplicates with the owner. Back up the item save function and existing item codes. Apply migration 95 after 94 with writes paused. Verify the private counter schema is inaccessible to API users, authenticated execution of the batch function, anonymous denial and unchanged historical rows. Run the [SKU checks](../../tests/database/README.md#phase-3g5-inventory-skus). Never assign historical codes as part of deployment. For rollback keep assigned codes and counter data, pause writes and restore compatible application and function versions together.
   - Before reopening writes, verify the new save RPC with the matching form, walk-in availability, named holds, reversal and wallet reconciliation using an isolated test owner. See the [3G.1 rollback notes](../../tests/database/README.md#phase-3g1-reservations).
   - For product groups, back up the schema, Storage and both backup handlers. Apply 96 only after 95. Compare existing rows and grants, then deploy export-full-backup and restore-full-backup-to-account together with JWT verification before enabling group creation. Repeat the [group recovery checks](../../tests/database/README.md#phase-3g6a-product-groups) on staging. Keep older backups available. If rollback is needed, disable new group writes and retain both tables and compatible backup handlers while groups exist.
   - For linking existing items, apply 97 after 96. Confirm authenticated execution and anonymous denial for group_existing_items(jsonb,jsonb). Compare business data and group counts before enabling the button. Run the [link checks](../../tests/database/README.md#phase-3g6d-existing-items) on staging. To pause linking, disable the new action and revoke execution of its RPC. Retain existing groups and links.
3. Confirm both profile owners and public catalog access with synthetic accounts. Verify anonymous grants, receipt ownership, the six time zones and per-owner invoice uniqueness. Check the existing public image bucket write policies independently, since staging uses narrower image permissions. Keep receipt storage private.
4. Verify production origins, JWT verification and required secret names. Deploy the matching three functions including their shared module. Check preflight, rejected origins, login and a read-only export. Run destructive recovery exercises only in staging. Keep replacement disabled on the shared project.
5. Promote the reviewed commit through `main` only when approved. Install the production-configured ZIP on Hostinger, preserving `.htaccess`. Compare the hosted assets using `tools/verify-hostinger.js`. Check login, footer, invoice, receipt, plugin switch, catalog and Paperang on a real phone. Start the [operating log](SMOKE_TEST_10DAY_LOG.md).
6. If a check fails, stop writes and preserve the failure report. Roll back the static files and compatible function versions together. Preserve privacy controls. Review SQL rollback separately. The old global invoice constraint cannot be restored if different owners have since used the same number. Check for collisions before any rollback and never renumber historical invoices automatically. A code rollback cannot undo database or Storage writes.

## Phase 3D recovery rehearsal

Local evidence uses PostgreSQL in memory with simulated authentication, Storage and PostgREST. Phase 3F later exercised the hosted path on staging. Repeat this checklist after significant recovery changes. The development app can connect to the shared backend. Use a separate project and synthetic data for this rehearsal.

1. Record the frontend commit, active Edge Function versions, settings and rollback sources privately. Confirm the project reference and a separate empty test account. Keep the original export outside public web folders and Git.
2. Deploy matching versions of `export-full-backup`, `restore-full-backup-to-account` and `restore-media-from-backup` with their shared module to the isolated project. Verify the expected and blocked CORS origins, login requirements, grants and private receipt bucket. No new SQL migration is needed for Phase 3D. Review Phase 3C migration 89 separately.
3. Download a full ZIP from the test source. Confirm a receipt, photo, paid invoice, return, goodwill entry and reminder history. Open the ZIP preview and inspect every warning. An older ZIP cannot supply media it never contained. A data-only export is insufficient.
4. Sign in as the empty target. Open Data Safety, upload the ZIP and choose Disaster Restore. Leave replacement off. Choose **Semak dahulu**. Check the target, records, media, conflicts and source account. A dry run still sends the ZIP to Supabase and may record a restore event and a temporary lock. Verify no business rows or Storage objects changed.
5. Confirm **Pulihkan sekarang** only in the isolated target. Verify stock, cash, refunds, receipt download, reminders, invoice links and target ownership. Reconcile the source and target amounts independently. Cross-account recovery assigns new invoice numbers. Check replay, concurrent rejection, failed media and lock release.
6. Retain the original ZIP until verification completes. Database and Storage requests run separately. A later network or database failure may leave partial rows or uploaded files. Stop and inspect the restore report before retrying. Reverting frontend files or Edge Functions cannot undo writes. Keep replacement off on the shared project.

## Phase 3B — 27 December 2026

The owner confirmed the live 0.1.1 catalog and Paperang checks. Physical printing and device details were not recorded. See the [release manifest](PRODUCTION_RELEASE_MANIFEST.md) for independent static checks. The following steps apply to the pending 0.1.2 ZIP.

1. Keep a private copy of the working site, including hidden rules. Upload the release ZIP outside the public site where possible. Extract its contents directly into the app document root. Preserve unrelated rules and publish the new hidden `.htaccess`. Leave the main domain, database, environment and Edge Functions unchanged. No server build is required.
2. Remove the installer from the public site and keep discarded archives private. Do not rely on a temporary workspace as the only backup. If the switch fails, restore the previous static files and rules together.
3. From the repo, run `node tools/verify-hostinger.js build/hostinger/RareBits-0.1.2-<commit>-Hostinger.zip` with the actual filename. It compares all JS/CSS assets and eight HTML routes, checks three headers and expects 403, 404 or 410 for the installer. A missing installer alone does not prove the deny rule works. Confirm the rules with the host, including HTML revalidation.
4. Confirm **Versi 0.1.2** after login. On a phone, open an existing receipt and download it individually and in a filtered ZIP. Compare the files. Recheck a real catalog link and Paperang. Record any failure without including customer information.

## Previous 0.1.1 preparation — 27 December 2026



Local evidence covers a clean Node 24 build, npm audit, security checks, 26 application tests, 28 PostgreSQL checks and the Edge browser sales flow. The browser checked the footer at desktop width and 390 × 844. The [database checks](../../tests/database/README.md) simulate Supabase Auth, Storage and API responses. The original checklist follows for reference. See Phase 3B above for the latest results.

### Hostinger handoff

1. Record the current document root, rewrite rules and published assets for app.genesix.my. Keep a restorable copy before switching builds.
2. Build the root of `genesixmy/rarebits-app` from `main` using Node 24 and npm 11. Use `npm ci` and `npm run build`. Supply the existing public Supabase URL and public anon or publishable key as described in `.env.example`. Keep privileged credentials out of the build.
3. Publish the contents of `dist/` with all hashed assets and the hidden `dist/.htaccess` file in the site document root. Merge the SPA rules with any existing host rules. If the server ignores .htaccess, configure equivalent internal rewrites to `index.html` while preserving the browser URL. Retain existing assets during the switch and route application deep links back to `index.html`. Keep real files available directly. Confirm a hard refresh of `/inventory` and `/invoices` works. Verify the footer says **Versi 0.1.1** without the Dev suffix.
4. If loading or navigation fails, restore the previous static files and rewrite rules together. A frontend rollback does not undo database writes or change Edge Functions. Do not run database migrations as part of this frontend release.

### Daily pilot log

- [ ] Open a valid shared `/cat/<code>` link in a private browser and reload it. Verify the catalog or its access prompt appears without signing in. Check the older `/c/<code>` route too. Missing assets must still return HTTP 404.
- [ ] In an invoice choose Cetak → Export Paperang. Confirm the PNG preview, amount, optional logo and QR. Download or share to the Paperang app and verify a physical print on the target device.
- [ ] Before the first sale, record opening stock and wallet balances. Download a full backup with media enabled and check the ZIP preview and media warnings.
- [ ] Reconcile each sale, reversal, return and adjustment against the actual invoice and ledger. Confirm stock and totals after refresh. Use disposable accounts for rehearsals.
- [ ] At closing, compare wallet movements and remaining units to the opening record. Check local dates near midnight and month end. Log discrepancies with version, date and reproducible steps, without customer data.
- [ ] Verify reminders, receipts, public catalog and invoice links on a phone. Record the deployed commit, responsible owner and rollback location.
- [ ] Verify the matching export and restore functions on an isolated Supabase project before using disaster recovery on real records. A GitHub or Hostinger frontend update alone cannot publish Edge Functions.

## A) Build & deploy
- [ ] Frontend `npm run build` pass.
- [ ] Edge functions deployed:
  - [ ] `export-full-backup`
  - [ ] `restore-full-backup-to-account`
  - [ ] `restore-media-from-backup`
- [ ] Migration local/remote in sync.

## B) Security gate
- [ ] `ALLOWED_ORIGINS` configured with production domains only.
- [ ] CORS allowed-origin test pass.
- [ ] CORS blocked-origin test pass.
- [ ] SECURITY DEFINER audit reviewed.

## C) Restore test gate
- [ ] Disaster restore happy path pass.
- [ ] Idempotency replay test pass (`phase=replayed`).
- [ ] Concurrency lock test pass (1 blocked, 1 completed).
- [ ] Corrupt ZIP negative test pass.
- [ ] Missing metadata negative test pass.

## D) Data integrity gate
- [ ] Active lock returns `0` post-restore.
- [ ] Orphan checks all `0`.
- [ ] Client-link integrity pass.
- [ ] Placeholder client check pass.

## E) Observability gate
- [ ] Last 24h failed_pct acceptable.
- [ ] p95 duration acceptable.
- [ ] restore events query pack reviewed.

## F) Operational readiness
- [ ] Incident rollback SOP acknowledged.
- [ ] On-call owner named.
- [ ] Final release manifest archived.

Signoff:
- Engineering: __________
- Product/Ops: __________
- Date (UTC): __________

