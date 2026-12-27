# Production Go-Live Signoff Checklist

Date: __________  
Owner: __________

## Phase 3D recovery rehearsal

Local evidence uses PostgreSQL in memory with simulated authentication, Storage and PostgREST. All hosted checks below remain open. The development app can connect to the shared backend. Use a separate project and synthetic data for this rehearsal.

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



Local evidence covers a clean Node 24 build, npm audit, security checks, 26 application tests, 28 PostgreSQL checks and the Edge browser sales flow. The browser checked the footer at desktop width and 390 × 844. The [database checks](tests/database/README.md) simulate Supabase Auth, Storage and API responses. The original checklist follows for reference. See Phase 3B above for the latest results.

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

