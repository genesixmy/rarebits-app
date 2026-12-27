# RareBits roadmap

The first year focuses on reliable daily use by the owner. Tournament work remains on hold.

## Phase 1 - Reproducible baseline

- Compare the development checkout with GitHub and the linked Supabase history. Keep pending local work separate from release changes.
- Verify clean installation, production build output, configuration, invoice and shipping tests, and login/logout with simulated backend responses.
- The current Hostinger release uses a manually supplied static ZIP. Exercise real login/logout and account switching with isolated test users. Record the evidence without credentials.

## Phase 2 - Core reliability

- Phase 2B completed locally on 27 December 2026. For dependency updates use Node 24 and npm 11, run `npm ci` in a clean checkout, then `npm run audit:security`, `npm run lint:security`, `npm test`, `npm run build` and `npm run check:security`. The audit requires npm registry access.
- Confirm the Hostinger build environment and response headers before publishing. Retest browser navigation and authentication when upgrading the Supabase SDK. Evaluate Supabase CLI 3 separately from the current CLI 2 workflow.
- Review uncommitted migrations against the linked project. Preserve applied versions. Keep pending Tournament SQL out of core deployments.
- Phase 2C completed the local account boundary and backup checks. Retest login, session changes, inventory, invoices, wallet and dashboard with two disposable accounts on an isolated Supabase project. Test the three Edge Functions and Storage policies there before any shared deployment.
- Phase 2D verified the core sales flow in Edge with a disposable PostgreSQL database. Repeat it against isolated Supabase Auth and PostgREST before release. Check invoice numbering and wallet posting dates around local midnight and at month end.
- Test backup and restore in a disposable project, including repeat requests and invalid archives. Extend security lint to general code checks and add CI, then record results in the release checklist.

## Phase 3 - Owner pilot

- Phase 3A prepared version 0.1.0. Use `develop` for changes and publish tested releases via `main`. The [release checklist](PRODUCTION_GO_LIVE_SIGNOFF.md) distinguishes local evidence from hosted verification.
- Phase 3B verified the 0.1.2 static release on Hostinger. Eight routes and 63 assets matched the local ZIP, the three expected security headers were present and the installer URL returned 403.
- Phase 3C adds [local reconciliation checks](tests/database/README.md#phase-3c-reconciliation) on `develop`. Migration 89 is pending on the shared backend. Verify the matching app and SQL together in isolation, then track ten real operating days in the [pilot log](SMOKE_TEST_10DAY_LOG.md). Keep simulated results separate.
- Phase 3D adds recovery checks for receipts, reminders, refund links, account balances and concurrent restores. The [hosted rehearsal](PRODUCTION_GO_LIVE_SIGNOFF.md#phase-3d-recovery-rehearsal) still needs a separate Supabase project.
- Phase 3E covers local owner workflows and report failures. See the [mobile and desktop checks](tests/database/README.md#phase-3e-owner-workflows). A failed report should offer a retry and must not imply zero sales or an empty customer list.
- Phase 3F is pending. Verify migration 89 and recovery functions in an isolated Supabase project, run two-account and real Storage checks, then review rollback and release evidence before promoting a build. Keep the ten-day operating log separate from automated tests.
- Before relying on recovery, deploy and verify the matching Edge Functions separately. Repeat the ZIP recovery on an isolated Supabase project with real file storage. Keep Tournament changes out of the pilot.

Run a full sales cycle using representative data. Reconcile stock, invoices and wallet balances independently. Verify public catalog, shared links, reminders and receipts on mobile. Release through main after checking the deployment source, rollback plan and signoff. Track issues found during daily use before expanding plugin scope.
