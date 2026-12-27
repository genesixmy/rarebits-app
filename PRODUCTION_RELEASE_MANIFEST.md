# Production release manifest

## Phase 3F staging evidence, 27 December 2026

Candidate 0.1.3 is prepared on `develop`. Hostinger and `main` remain on 0.1.2 at `1968824b`. All eight HTML routes and 63 assets matched the previous ZIP. The three expected headers passed and the installer returned 403.

### Scope and evidence

- Verified clean installation with Node 24 and npm 11, production and full npm audits with zero reported vulnerabilities, build, ESLint, security checks, 36 application tests, 41 PostgreSQL tests, both Edge browser flows and Deno type checks for all three functions.
- The isolated project `rarebits-staging` started with no public tables, users or buckets. It received a schema-only baseline, core patches 87–92, signup triggers and three buckets. Storage policies and RPC grants were explicitly provisioned for testing. The initial public schema includes existing Tournament objects through 85. Migration 86 was excluded. Staging SQL was run directly, so its migration history is not a production baseline.
- Staging functions with JWT verification enabled were export v1, account restore v2 and media restore v1. CORS allowed the local test origins. Blocked requests returned 403 and missing authentication returned 401. The staging allowlist must stay separate from production.
- Tested multiple synthetic owners with Auth, PostgREST, RPCs and real Storage. The second sale reproduced a global invoice-number collision before 92. After 92 it passed payment, reversal, repayment, return and goodwill. Staging SQL lint passed, all six date functions retained Malaysia time and anonymous execution was denied on the 27 reviewed owner routines.
- A full export contained a profile image and private receipt. Another owner could not read the source receipt or use the media-only restore. Invalid ZIP and missing metadata returned 400. Preview left target business totals unchanged. Concurrent requests produced one successful restore and one 409. Replay preserved one invoice, one wallet, three postings, two refund types, four units, RM120 in cash and a RM20 final invoice. The receipt bytes matched. No active lock remained.
- Checked the restored customer, invoice lines, reminder occurrence, image and receipt. No orphan lines or mismatched client, wallet or refund ownership were found in the rehearsal. The first trial exposed a second empty signup wallet. Fresh trials after the fix had one wallet. Earlier synthetic fixtures remain in staging.
- Edge with a 390 × 844 viewport and the real staging backend verified login, restored inventory, Dashboard, invoice filters, receipt ZIP and plugin controls. Checked the desktop footer and logout. A separate signed-in session retained the plugin preference. A different account kept its own setting.

### Production hold

The live project has 131 applied migrations through 88 and still uses export v8, account restore v34 and media restore v6. The legacy profile policy and anonymous grants on owner RPCs require attention before daily use. The release is pending the [production steps](PRODUCTION_GO_LIVE_SIGNOFF.md#phase-3f-production-hold). Real device checks and ten operating days are still outstanding.

## Previous record from 27 December 2026 — owner pilot

- Hostinger serves a static build at `app.genesix.my` from `genesix.my/public_html/app`. Hostinger extracted the supplied ZIP. No automatic Git deployment was confirmed.
- Live release `0.1.1` corresponds to `6a1d1b81`. All eight HTML routes and 63 JS/CSS files matched the ZIP. Its public ZIP URL returned 404 on recheck. This does not establish whether discarded copies still exist. Three expected security headers were missing.
- Candidate `0.1.2` requires a separate static deployment. Follow the [handoff and rollback checks](PRODUCTION_GO_LIVE_SIGNOFF.md). Keep previous archives outside the public document root.
- Linked SQL lint passed. The development checkout and remote shared 131 migration versions including the two December payment fixes. The pending Tournament migration ending in 86 stays on hold. This comparison includes local files outside the release commit.
- The active export, account restore and media restore functions were still versions 8, 34 and 6 respectively. The December restore changes are pending. Secret names were present. Values and live CORS behavior were not verified. No backend changes accompanied this frontend release.

## Historical snapshot — March 2026



Date: 2026-03-06  
Project Ref: `girohykpugyiqzssmiio`

## Git
- Commit: `60a197a441733cf5f05bccf92d207d670f36ccb1`
- Branch: `claude/persist-form-data-tabs-011CV3DFjx8DLe4S8XuUjuvh`

## Edge Functions (deployed)
- `export-full-backup`: version `8` (ACTIVE)
- `restore-full-backup-to-account`: version `34` (ACTIVE)
- `restore-media-from-backup`: version `6` (ACTIVE)

## Migrations
- Local vs remote: **in sync**
- Latest applied migration: `20260306000061`

## Required Secrets
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_DB_URL`
- `ALLOWED_ORIGINS`

## Notes
- CORS allowlist active via `ALLOWED_ORIGINS`.
- Production verbose logs reduced via `VITE_ENABLE_DEBUG_LOGS=false`.
