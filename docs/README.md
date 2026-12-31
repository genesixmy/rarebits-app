# RareBits documentation

[Repository guide](../README.md) · [Learning center](learning-center/) · [Plugin notes](plugins/) · [Vault readiness](vault-readiness.md) · [Vault domains and store isolation](vault-domains.md)

## Development

- [AI_CODE_RULES.md](development/AI_CODE_RULES.md)
- [PLUGIN_BOUNDARY_RULES.md](development/PLUGIN_BOUNDARY_RULES.md)
- [PLUGIN_ISOLATION_FOUNDATION.md](development/PLUGIN_ISOLATION_FOUNDATION.md)
- [ROADMAP.md](development/ROADMAP.md)

## Operations and recovery

- [PRODUCTION_DATA_INTEGRITY_GATES.md](operations/PRODUCTION_DATA_INTEGRITY_GATES.md)
- [PRODUCTION_ENV_BASELINE.md](operations/PRODUCTION_ENV_BASELINE.md)
- [PRODUCTION_GO_LIVE_SIGNOFF.md](operations/PRODUCTION_GO_LIVE_SIGNOFF.md)
- [PRODUCTION_INCIDENT_ROLLBACK_SOP.md](operations/PRODUCTION_INCIDENT_ROLLBACK_SOP.md)
- [PRODUCTION_OBSERVABILITY_PACK.md](operations/PRODUCTION_OBSERVABILITY_PACK.md)
- [PRODUCTION_RELEASE_MANIFEST.md](operations/PRODUCTION_RELEASE_MANIFEST.md)
- [PRODUCTION_SECURITY_GATE.md](operations/PRODUCTION_SECURITY_GATE.md)
- [RESTORE_PRODUCTION_RUNBOOK.md](operations/RESTORE_PRODUCTION_RUNBOOK.md)
- [SMOKE_TEST_10DAY_LOG.md](operations/SMOKE_TEST_10DAY_LOG.md)

## Historical notes

- [DAY1_BASELINE_AND_GUARDRAIL.md](archive/notes/DAY1_BASELINE_AND_GUARDRAIL.md)
- [DAY2_RELEASE_SAFETY_PIPELINE.md](archive/notes/DAY2_RELEASE_SAFETY_PIPELINE.md)
- [DAY3_QUERY_INVALIDATION_AUDIT.md](archive/notes/DAY3_QUERY_INVALIDATION_AUDIT.md)
- [DAY4_DAY5_EXTRACT_ONLY_REFACTOR.md](archive/notes/DAY4_DAY5_EXTRACT_ONLY_REFACTOR.md)
- [DAY6_DASHBOARD_REFRESH_STABILIZATION.md](archive/notes/DAY6_DASHBOARD_REFRESH_STABILIZATION.md)
- [DAY7_CATALOG_HYDRATION_HARDENING.md](archive/notes/DAY7_CATALOG_HYDRATION_HARDENING.md)
- [DAY8_SQL_SECURITY_AUDIT_PACK.md](archive/notes/DAY8_SQL_SECURITY_AUDIT_PACK.md)
- [FIN_AUDIT_1_DEV_NOTE.md](archive/notes/FIN_AUDIT_1_DEV_NOTE.md)
- [PR_RESTORE_HARDENING.md](archive/notes/PR_RESTORE_HARDENING.md)
- [REALITY_CHECK_RINGKAS.md](archive/notes/REALITY_CHECK_RINGKAS.md)
- [RELEASE_NOTES.md](archive/notes/RELEASE_NOTES.md)
- [RESTORE_AGENT_HANDOFF_2026-03-03.md](archive/notes/RESTORE_AGENT_HANDOFF_2026-03-03.md)
- [RESTORE_NEXT_AGENT_CHECKLIST.md](archive/notes/RESTORE_NEXT_AGENT_CHECKLIST.md)

## Historical SQL

Reference only. These older fixes can overwrite newer functions. Deploy only reviewed changes from [Supabase migrations](../supabase/migrations/).

- [DEPLOY_UPDATED_FUNCTIONS.sql](archive/sql/DEPLOY_UPDATED_FUNCTIONS.sql)
- [FIX_ALL_INVOICE_FUNCTIONS.sql](archive/sql/FIX_ALL_INVOICE_FUNCTIONS.sql)
- [FIX_DELETE_INVOICE.sql](archive/sql/FIX_DELETE_INVOICE.sql)
- [FIX_DELETE_INVOICE_FINAL.sql](archive/sql/FIX_DELETE_INVOICE_FINAL.sql)
- [FIX_DELETE_INVOICE_WITH_LOG.sql](archive/sql/FIX_DELETE_INVOICE_WITH_LOG.sql)
- [FIX_MARK_INVOICE_AS_PAID.sql](archive/sql/FIX_MARK_INVOICE_AS_PAID.sql)
- [FIX_MARK_INVOICE_AUTO_UPDATE_ITEMS.sql](archive/sql/FIX_MARK_INVOICE_AUTO_UPDATE_ITEMS.sql)
- [FIX_MARK_INVOICE_WITH_ITEM_NAMES.sql](archive/sql/FIX_MARK_INVOICE_WITH_ITEM_NAMES.sql)
- [FIX_REVERSE_INVOICE_PAYMENT.sql](archive/sql/FIX_REVERSE_INVOICE_PAYMENT.sql)
- [extensions.sql](archive/sql/extensions.sql)
- [fix_rpc.sql](archive/sql/fix_rpc.sql)
- [production_dump.sql](archive/sql/production_dump.sql)
