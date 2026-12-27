# Smoke Test 10-Day Log

Use a private working copy for actual balances. Keep customer details, invoice links, backups and amounts out of Git. Start with the first real operating day on the build being evaluated. Local fixtures do not count as pilot days.

## Daily reconciliation

1. Record the date in Malaysia, version or commit, opening stock per SKU and each Business wallet's opening balance. Keep Personal separate.
2. For each SKU, add purchases, physical returns and restored units from reversals. Subtract paid units and any recorded stock removals. Compare with closing quantities after refresh. Reserved units affect availability. Goodwill does not add stock.
3. Per wallet, add money received and subtract money paid out, including reversals, adjustments and refunds. Compare the expected closing balance with the actual wallet. Transfers between Business wallets cancel in the combined balance. Compare that total with Dashboard.
4. Compare Sales and Dashboard over identical invoice dates. Wallet uses transaction dates. A late payment or a refund processed in a later month can legitimately land in another cash period. Record the reason and investigate any unexplained difference before relying on the totals.
5. Check the monthly CSV against the same wallet and filters. At month end include a transaction on each side of midnight if available. Never create fake production sales to fill the checklist.

| Day | MY date | Build | Stock difference (units) | Cash difference (RM) | Sales and profit checked | Notes |
|---|---|---|---|---|---|---|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |
| 4 | | | | | | |
| 5 | | | | | | |
| 6 | | | | | | |
| 7 | | | | | | |
| 8 | | | | | | |
| 9 | | | | | | |
| 10 | | | | | | |

## Daily Core Checklist
1. Login/logout flow.
2. Item create/edit/save.
3. Invoice create/paid -> wallet update.
4. Refund/return dashboard refresh behavior.
5. Verify backup export and warnings. Rehearse restore only on an isolated account and project.
6. Catalog edit/save on first load.
7. Wallet receipt preview/download.

## Day-by-Day Record

### Day 1
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

### Day 2
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

### Day 3
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

### Day 4
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

### Day 5
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

### Day 6
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

### Day 7
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

### Day 8
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

### Day 9
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

### Day 10
- Date:
- Build evidence or release reference (once per version) __________
- Core checklist: PASS / FAIL
- Bugs found:
- Severity:
- Action taken:

## Exit Criteria
- No blocker bug open.
- No data integrity defect in backup/restore flow.
- 3 consecutive days without critical regression.

