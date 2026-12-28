# RareBits

RareBits manages inventory, reservations, invoices and wallet transactions. Work from this directory. The nested `rarebit/` is a separate application.

## Local development

Use Node.js 24 and npm 11. Copy `.env.example` to `.env` and set the public URL and publishable or anon key for a **staging** project. Supabase CLI links are local to each checkout. Confirm the project before linking or running a test sale. Never put a service role key in browser configuration.

```sh
npm ci
npm run check:env
npm test
npm run dev
```

Run `npm run lint:security`, `npm run build` and `npm run check:security` before release. See the [database tests](tests/database/README.md) for isolated SQL and browser checks.

## Repository guide

- [Documentation index](docs/README.md) and [changelog](CHANGELOG.md)
- [Roadmap](docs/development/ROADMAP.md) and [development rules](docs/development/AI_CODE_RULES.md)
- [Release checklist](docs/operations/PRODUCTION_GO_LIVE_SIGNOFF.md) and [pilot log](docs/operations/SMOKE_TEST_10DAY_LOG.md)
- [Active migrations](supabase/migrations/) and [Edge Functions](supabase/functions/)

Use `main` for reviewed releases and `develop` for integration. Keep feature work on separate branches. Hostinger uses a static ZIP. A Git push alone does not install it. Compare the target's migration history before applying individual reviewed changes.
