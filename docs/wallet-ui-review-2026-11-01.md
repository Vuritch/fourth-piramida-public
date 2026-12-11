# Wallet UI regression review — 1 November 2026

The redesigned Wallet is ready for learning and Admin training using the updated [operator guide](wallet-operator-guide.md). The layout is preserved. The regressions found during this review have been corrected; the checks below found no remaining regression in the covered flows.

## Corrections

- Direct Admin credits and deductions now accept the empty optional note and record an explicit default audit reason. Entered notes retain the API's minimum length. Other action notes no longer falsely claim to be internal when they can appear in Partner notifications.
- Authorized Partner users can open protected bank details. Loading stops on failure; closing and reopening retries. Pending accounts are not described as verified. Cancelled requests cannot update an old dialog.
- Review-queue HTTP/network failures show Retry instead of disappearing as an empty queue. Old pagination responses cannot contaminate another category. Navbar queue shortcuts work with an individual Wallet selected.
- Unified activity search can paginate without a SQL parameter error. Missing, mismatched and foreign cursors are rejected. Booking references, tour names and linked payment references are searchable; corrected legacy top-up links do not create duplicate movements.
- Activity entries use actual posting signs for incoming/outgoing indicators. Request status badges remain visible, including Approved and reconciliation states. Recovery-case creation has an accurate label. Linked booking buttons use the actual booking ID.
- Keyboard interaction with a nested receipt/action button no longer opens the entire row. Mobile headers, status badges, long references, queue controls and directory filters fit the viewport.
- Localization messages were synchronized. The operator guide now matches the new menu names, Bank Accounts instructions, automatic bank-detail access logging and numbered pagination.

## Verification

| Check | Result | Evidence |
| --- | --- | --- |
| Wallet and related booking integration regressions | 88 passed, no skips | `test-results/wallet-ui-recheck-20261101/backend/wallet-integration.log` |
| Shared input/control regressions, including dropdown keyboard, form reset and RTL | 76 passed | `test-results/wallet-ui-recheck-20261101/input-controls.log` |
| Authenticated browser journeys against the final production build | 11 passed | `test-results/wallet-ui-recheck-20261101/final/wallet-browser.log` |
| Fresh API and Web production builds | Passed | `test-results/wallet-ui-recheck-20261101/final/` |
| API and Web type checks | Passed | `test-results/wallet-ui-recheck-20261101/typecheck-api.log`, `typecheck-web.log` |
| Lint and localization audit | Passed; zero untranslated-code findings | `test-results/wallet-ui-recheck-20261101/lint.log`, `i18n-check.log` |

The browser checks cover deposits and retries, approval, optional direct-credit notes, Finance transfers, protected bank details and failures, payout preview/finalization, approved payout status, foreign-currency preview invalidation, Wallet booking reservation/capture, global configuration, exact queue records, queue failure/retry, late pagination responses, filtered history paging, four languages, Arabic RTL, keyboard input, 320px layouts and dark mode.

All financial test writes used isolated owned schemas with fictional users/payments and background jobs disabled. Test schemas were removed. Existing application balances and payment history were not changed. The original generated Next declaration file was restored.

This is a Wallet regression review. Real receiving-account verification, bank ownership, actual transfer evidence and unresolved Finance evidence reviews remain operator responsibilities described in the guide. It is not a full production-release certification of every Finance page.
