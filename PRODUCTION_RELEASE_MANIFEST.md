# Production release manifest

## 27 December 2026 — owner pilot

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
