# RareBits roadmap

The first year focuses on reliable daily use by the owner. Tournament work remains on hold.

## Phase 1 - Reproducible baseline

- Compare the development checkout with GitHub and the linked Supabase history. Keep pending local work separate from release changes.
- Verify clean installation, production build output, configuration, invoice and shipping tests, and login/logout with simulated backend responses.
- Open checks before release: confirm the Hostinger branch and build settings for app.genesix.my. Exercise real login/logout and account switching with isolated test users. Record the evidence without credentials.

## Phase 2 - Core reliability

- Review npm advisories, starting with cross-spawn, Vite and the router. Upgrade in small steps and rerun tests after each change. Restrict development server access and review injected debug scripts.
- Review uncommitted migrations against the linked project. Preserve applied versions. Keep pending Tournament SQL out of core deployments.
- Test item creation, invoice payment, reversal, returns, wallet and dashboard reconciliation. Verify totals and inventory after reload and check user isolation with a second account.
- Test backup and restore in a disposable project, including repeat requests and invalid archives. Add automated lint and CI, then record results in the release checklist.

## Phase 3 - Owner pilot

Run a full sales cycle using representative data. Reconcile stock, invoices and wallet balances independently. Verify public catalog, shared links, reminders and receipts on mobile. Release through main after checking the deployment source, rollback plan and signoff. Track issues found during daily use before expanding plugin scope.
