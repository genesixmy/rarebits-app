# RareBits changelog

## Unreleased - 2026-12-26

- Started local integration on develop from 3aef331f. Simulating a merge of origin/main at 7965e540 produced the same committed tree. The two later commits on the previous remote development branch were excluded pending review.
- Fixed the Windows build command so Vite runs after the metadata generator. Node now detects the generator entry point with a file URL.
- Added npm test for six invoice fee and shipping cases and npm run check:env for browser configuration. Both run in the release guardrail.
- Changed logout to let Supabase read the stored session before clearing browser data. Users receive a warning if server logout fails.

### Baseline observations

- Supabase history matched 129 local versions through 20260316000085. Only 20260316000086 (Tournament group stage) was pending in the dry run. Public schema lint passed. No migrations were applied.
- npm audit reported 29 findings in total, including 14 with development dependencies omitted. The latter included one critical finding in cross-spawn. These counts reflect the audit date and do not establish runtime exposure.
- Browser checks used simulated Supabase responses. Live account isolation, financial transactions and disaster recovery remain unverified.
