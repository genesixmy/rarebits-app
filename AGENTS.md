# RareBits development

Work in the checkout containing this file. Edit the root `src/` application. The nested `rarebit/` contains another app. Read `docs/development/AI_CODE_RULES.md` and the plugin boundary documents in `docs/development/` before changing architecture.

## Scope and branches

- Prioritise the owner's daily inventory, sales, invoices, clients, wallet, dashboard and recovery workflows. Tournament development is paused. Preserve pending work and migrations.
- Use `develop` for integration and `main` for stable releases. Confirm which branch Hostinger deploys before publishing changes. Check `git worktree list` and local changes before switching or merging.
- Keep the Supabase service role and database credentials out of browser code and logs. Confirm the target project before any database operation. Keep test data separate from production.

## Baseline checks

Use Node 24 and npm 11 to reproduce the December 2026 baseline. Run `npm ci` in a clean checkout because it replaces node_modules. Include `docs/learning-center/` in the build context.

1. Configure `.env` from `.env.example` with the intended project's public values.
2. Run `npm run check:env`, `npm test` and `npm run build`. Confirm fresh HTML, CSS and JS in `dist/`. The generator also writes `public/llms.txt`.
3. With a verified Supabase link, `npm run guardrail:check` runs the above checks and SQL lint on the linked public schema. Review migration history separately. A passing lint does not verify RLS or transaction integrity.
4. Run the manual checklist in `docs/operations/SMOKE_TEST_10DAY_LOG.md` on an isolated test account before release. Use `docs/operations/PRODUCTION_GO_LIVE_SIGNOFF.md` for production evidence.

See `docs/development/ROADMAP.md` for open work and `CHANGELOG.md` for the latest local changes.
