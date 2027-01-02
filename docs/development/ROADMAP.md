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

- Phase 3A prepared version 0.1.0. Use `develop` for changes and publish tested releases via `main`. The [release checklist](../operations/PRODUCTION_GO_LIVE_SIGNOFF.md) distinguishes local evidence from hosted verification.
- Phase 3B verified the 0.1.2 static release on Hostinger. Eight routes and 63 assets matched the local ZIP, the three expected security headers were present and the installer URL returned 403.
- Phase 3C adds [local reconciliation checks](../../tests/database/README.md#phase-3c-reconciliation) on `develop`. Migration 89 is pending on the shared backend. Verify the matching app and SQL together in isolation, then track ten real operating days in the [pilot log](../operations/SMOKE_TEST_10DAY_LOG.md). Keep simulated results separate.
- Phase 3D adds recovery checks for receipts, reminders, refund links, account balances and concurrent restores. The [hosted rehearsal](../operations/PRODUCTION_GO_LIVE_SIGNOFF.md#phase-3d-recovery-rehearsal) ran in Phase 3F.
- Phase 3E covers local owner workflows and report failures. See the [mobile and desktop checks](../../tests/database/README.md#phase-3e-owner-workflows). A failed report should offer a retry and must not imply zero sales or an empty customer list.
- Phase 3F passed on isolated Supabase staging. Version 0.1.3 awaits [production signoff](../operations/PRODUCTION_GO_LIVE_SIGNOFF.md#core-production-hold), including migrations 89 through 92 and matching Edge Functions. Keep Tournament changes out of the release.

Run a full sales cycle using representative data. Reconcile stock, invoices and wallet balances independently. Verify public catalog, shared links, reminders and receipts on mobile. Release through main after checking the deployment source, rollback plan and signoff. Track issues found during daily use before expanding plugin scope.

## Phase 4 - Online store

### 4G — Buyer flows after [Stripe sandbox verification](../vault-orders.md)

Google sign-in and seller approval passed the local staging trial. WhatsApp delivery with a public invitation link is still pending. Retain the following acceptance criteria for online verification.

- Extend the [buyer invitation flow](../vault-buyers.md) in staging. Sellers can invite a customer with a name and phone number, without entering an email. Open a prefilled WhatsApp message for the seller to review and send. Keep registration optional.
- Offer **Teruskan dengan Google** first and retain the email magic link as a fallback. Keep buyer access separate from seller access. Preserve the invitation through sign-in without exposing its token to the identity provider.
- Keep invitations store-specific, revocable, single-use and valid for 30 days. Previews must not redeem them. Expiry leaves the customer, invoices and account intact.
- Verify the sign-in on the server. If the existing customer has no trusted matching email, require the seller to confirm the recipient before linking. Never overwrite an existing email automatically. Only show orders the linked buyer is entitled to see.
- Test on mobile and desktop with fictitious buyers. Cover forwarded links, wrong accounts or stores, expired and reused invitations, seller approval, returning sign-in and email fallback. Verify that pending requests cannot read order history.

### 4H through 4L.7.2 — current position

4H verified a private Node package against the demo staging store. Staging buyer callbacks are restricted to loopback ports 3101 and 4105. See [buyer and hosting checks](../vault-buyers.md). The [4I.1 architecture review](../vault-domains.md) keeps one store per seller, multiple addresses per store and a shared storefront implementation. The local tests cover two browser storefronts and four concurrent PostgreSQL shops. The 4I tests did not change any domain or deployment.

| Phase | Next deliverable |
|---|---|
| 4I.2 | [Address registry and seller RPC](../vault-domains.md) passed local rollback and PostgreSQL concurrency tests. Migration 121 has not been deployed. |
| 4I.3 | [Local host routing](../vault-domains.md) passed with two shops on one server, aliases and a simulated Edge reader. Migration 122 remains local. |
| 4I.4 | [Seller domain controls](../vault-domains.md) passed local tests with simulated responses. Migrations 121–122 remain local. |
| 4I.5 | [Domain verification simulation](../vault-domains.md) passed locally with expiry, quarantine and primary fallback. Use the updated 121–122 with 123. No DNS or deployment changes. |
| 4I.6A | [Seller funds policy and sandbox isolation](../vault-domains.md) tested locally. Zero sales commission. No custody, payouts, refund initiation or platform guarantee of seller losses. Migration 124 remains local. |
| 4I.6B | [Buyer scope and invitations](../vault-domains.md) tested locally with two shops and simulated Google login. Migration 125 remains local. |
| 4I.6C | [Scoped checkout and reconciliation](../vault-domains.md) passed locally with two shops and synthetic sales and refund records. Migration 126 remains local. Live payments stay disabled. |
| 4I.7 | [Four-shop concurrency and reconciliation](../vault-domains.md) passed on disposable PostgreSQL. Migration 127 removes the table-wide invoice numbering lock and remains local. |
| 4J.1 | The owner connected rarebits.my to Business Web Hosting. DNS and HTTPS checks passed on the apex and www on 2027-01-02. |
| 4J.2 | [Standalone Vault UAT package](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) passed local Node 24 checks, including simulated HTTPS login and two-shop regression tests. Migrations 121–127 remain local. |
| 4J.3A | The provider does not guarantee a stable proxy IP. A separate [transport test ZIP](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) passed local checks. The first upload to vault-uat.rarebits.my returned 503 because startup rejected PORT before listen(). Diagnostic ZIP 4J3A2 passed local tests with valid, missing and invalid PORT. After redeployment, all 20 HTTPS checks passed on 2027-01-02 MYT, including the 401 → 204 → 401 sequence on six sample routes. Loopback was observed on /check. No store credentials were used. |
| 4J.3B | Hostinger confirmed absent PORT and managed routing isolation. The isolated [4J3B probe](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) shares the private UAT listener, exact peer, host and HTTPS checks. Both extracted packages passed local tests. The deployed probe passed all nine HTTPS checks on 2027-01-02 at 05:47 MYT. Four readiness requests returned 204 and five inactive routes returned 404. All responses were empty with no-store and no Set-Cookie. The store ZIP embeds UI assets. Header overwrite and sensitive log redaction remain unconfirmed. |
| 4J.4 | [Device-restricted catalog](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) passed local and extracted ZIP checks with the actual staging demo shop on 2027-01-02. Four products, seven variants, photo and stock reads, search and an in-memory cart were tested at 390 and 1440 px. The shop has no published website profile. No buyer gateway, sessions or writes. Hostinger verification passed on 2027-01-02 at 06:06 MYT at both viewport widths. Unsigned store and catalog reads returned 403, login and checkout returned 404, and the reservation button was disabled. |
| 4J.5 | On 2027-01-02 the owner verified Google sign-in and the existing cancelled RM93.50 order on port 4105. The device reads the hosted 4J.4 catalog while the local server handles buyer sessions with staging. Invitation and pending approval checks on 4105 used simulated data. Hosted login stays closed pending log protection review. |
| 4J.6 (complete) | On 2027-01-02 the port 4105 device preview verified staging guest checkout, regional and free shipping, pickup, order reload, cancellation and restoration of one- and two-product holds using the hosted demo catalog. Linked buyer history passed with simulated identity at both screen sizes. The owner also signed in with Google and confirmed the RM125 order appeared in history and changed to cancelled after cancellation. Payment requests are rejected. Hosted checkout stays closed. |
| 4K.1 | Device preview on port 4105 retains the buyer view during session checks and the cart during reservation. Delayed responses and session rejection tested with simulated accounts. The owner confirmed the flicker was resolved on 2027-01-02. |
| 4K.2 | The website editor now has seven section shortcuts beside the draft controls. Browser checks at 390 and 1440 px used a simulated store and confirmed that navigation preserves edits without saving or publishing. |
| 4K.3 | Seller and buyer walkthroughs at 390 and 1440 px reproduced two losses of unsaved state. See [audit and retest](../vault-buyers.md#4k3-dan-4k4). |
| 4K.4 | Keep the owner-scoped editor mounted through product searches and keep the cart when opening shipping details. Both cases passed browser retests with simulated data. |
| 4L | [Local recovery and staging review](../operations/VAULT_4L_READINESS.md) passed for the tested scope. Hosted controls, full Auth and Storage recovery and owner acceptance remain open. |
| 4L.1 | [Staging migration rehearsal](../operations/VAULT_4L1_STAGING.md) passed on a local restore of the two application schemas. Staging stayed on the pre-121 schema during that rehearsal. |
| 4L.2 | [Staging installation](../operations/VAULT_4L2_STAGING.md) completed with migrations 121–127. Seller access, checkout cancellation, hold release and reconciliation passed. New sandbox payments stay off. |
| 4L.3 | [UAT hosting checks](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) passed for the restricted catalog and simulated HTTPS login. Hosted buyer access remains closed pending proxy and log controls. HSTS tested locally only. |
| 4L.4 | [Local recovery](../operations/VAULT_4L4_RECOVERY.md) verified the staging database, simulated sessions and file copies. Five source PDFs were unreadable and 12 objects lacked owners. Full Supabase Auth and Storage recovery remains open. |
| 4L.5 | [Local UAT](../operations/VAULT_4L5_ACCEPTANCE.md) passed automated cart and order scenarios. The owner confirmed all three local checks on 2 January 2027. Owner acceptance on the approved hosted path is still pending. |
| 4L.6 | [Hostinger Business review](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) confirmed the closed catalog rejected synthetic callbacks and buyer requests. Private buyer checks passed locally. Keep hosted buyer access off pending proxy and log confirmation. |
| 4L.6A | Hostinger found the synthetic callback query in the 404 access log. Keep buyer access local. Private ZIPs now go to a separate local folder. Evaluate a staging Google popup and an isolated buyer endpoint before any hosted login. |
| 4L.7.1 | [Local Google popup](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) reads a one-time history summary for a single reviewed staging buyer on localhost port 4107. Browser simulations passed. The owner saw both previous orders after real Google login. No new session remained open in the staging check. Hosted access remains closed. |
| 4L.7.2 | [Staging session](../operations/VAULT_4L72_SESSION.md) active on localhost port 4107 for one reviewed buyer. Owner verified Google login, navigation, refresh and logout. No recently opened Auth session remained after logout. Hosted buyer access stays closed. |
| 4M | Prepare the owner launch on the chosen production domain after signoff. |

Subdomain setup, production deployment and activation of live payments remain separate decisions.
