# Local rollout results — 9 November 2026

The new schema migration was applied to the local demo database. No remote deployment was performed. Both Wallet and financial integrity checks passed before and after the transition.

13 partners completed transition. 15 historical partner/currency/month periods were closed. Financial balances for 5 partners were preserved because their pre-existing negative Wallet balances require attribution/reconciliation before older Finance can be converted safely. The new schema and default-OFF warning setting apply to these partners as well.

All warning settings default to OFF. Current-month Finance remains open until its calendar month ends.

| Partner | Wallet before (USD) | Wallet after (USD) | Historical periods closed | Overdue after (USD) | Transition status |
|---|---:|---:|---:|---:|---|
| Finance Lab Partner | 1199.46 | 1199.46 | 0 | 0.00 | COMPLETED |
| Sunrise Holidays Hurghada | 0.00 | 0.00 | 0 | 0.00 | COMPLETED |
| test 1 | 32606.96 | 32606.96 | 0 | 0.00 | COMPLETED |
| Egypt Panorama Tours | 0.00 | 0.00 | 0 | 0.00 | COMPLETED |
| TUI Germany | 5200.00 | 5074.00 | 1 | 0.00 | COMPLETED |
| FTI Holidays | 12000.00 | 10094.00 | 2 | 0.00 | COMPLETED |
| Itaka Poland | 6500.00 | 4594.00 | 2 | 0.00 | COMPLETED |
| Rainbow Tours | 0.00 | -1906.00 | 2 | 1906.00 | COMPLETED |
| Travco Inbound | 0.00 | -1906.00 | 2 | 1906.00 | COMPLETED |
| Memphis Tours UK | 0.00 | -1906.00 | 2 | 1906.00 | COMPLETED |
| Skyline Voyages Paris | 0.00 | -1906.00 | 2 | 1906.00 | COMPLETED |
| Red Sea Horizons | -320.00 | -320.00 | 0 | Requires reconciliation | RECONCILIATION_REQUIRED |
| Blue Sky Egypt | -480.00 | -480.00 | 0 | Requires reconciliation | RECONCILIATION_REQUIRED |
| Hotelplan Switzerland | -200.00 | -200.00 | 0 | Requires reconciliation | RECONCILIATION_REQUIRED |
| Al-Tayyar Group | -350.00 | -350.00 | 0 | Requires reconciliation | RECONCILIATION_REQUIRED |
| Neckermann Reisen | -150.00 | -150.00 | 0 | Requires reconciliation | RECONCILIATION_REQUIRED |
| Kuoni Switzerland | 0.00 | -1906.00 | 2 | 1906.00 | COMPLETED |
| test | 0.00 | 0.00 | 0 | 0.00 | COMPLETED |

Amounts transferred from Finance to Wallet are reclassifications of existing obligations, not additional debt. Overdue is already included in the negative Wallet balance. The current-month balance and detailed original-month breakdown are preserved in the companion JSON report.

## Verification

- Finance regression suite: 35 passing tests.
- Wallet/booking regression suite: 93 passing tests.
- Calendar, settlement, arithmetic and permission unit checks: 13 passing tests.
- Monthly Finance browser suite: 3 passing journeys, with API server-error checks.
- Dedicated monthly accounting suite: 12 passing tests, including worker rollover, concurrent retry, surplus repayment reversal, imported proofs, and missing FX.
- API/web builds, type checking, localization audit, lint and migration validation completed.

## Screenshots

- [Finance with overdue](../test-results/finance-check-1794237118525/partner-monthly-overdue.png)
- [Finance after overdue repayment](../test-results/finance-check-1794237118525/partner-monthly-cleared.png)
- [Wallet warning](../test-results/finance-check-1794237118525/partner-wallet-warning.png)
- [Admin booking partner warning](../test-results/finance-check-1794237118525/admin-booking-warning-name.png)
- [Create Partner warning setting enabled](../test-results/finance-check-1794237118525/create-partner-warning-toggle.png)

[Full implementation guide](monthly-wallet-finance.md)
