# Wallet audit fixes and verification — 1 November 2026

The Wallet issues identified in this chat have been corrected. The current operator guide is [wallet-operator-guide.md](wallet-operator-guide.md); API/operational details are in [wallet-technical-guide.md](wallet-technical-guide.md).

## Result

Ready for learning and Admin training against the corrected behavior. Real bank execution remains an operator task. The repaired historical booking requires Finance evidence review, and the repaired showcase bank destination is an encrypted pending revision requiring ownership verification. These states are deliberately visible rather than being represented as verified payments.

## Changes

- Company receiving instructions come from published configuration; removed the independent fixed bank card.
- Bank decryption/validation fails explicitly, without substitute details. Configuration exposes a readiness flag without encrypted details. Unreadable destinations cannot be verified or used for new payout preview/approval/processing.
- Account-funded booking obligations/earnings stay in Finance. Explicit Wallet bookings retain reservation, capture, recognized collection, cancellation and recovery behavior. Other reservations remain intact.
- Direct USD credits and reviewed deposits share normalized reference and receipt-fingerprint checks. Direct duplicate credits are blocked. Exceptional separate payments with matching evidence require reviewed duplicate acknowledgement.
- Previous-instruction and zero-fee confirmations require deliberate input. Receipt limit/help/accepted types agree on PDF/JPEG/PNG, 5 MB.
- Global configuration supplies enabled currencies independently of Partner selection. Global and Partner policy forms have explicit scope.
- Foreign Finance payouts derive availability and labels from route source currency. Funding/route/input changes invalidate previews.
- Restored complete paginated deposit/withdrawal queues, exact totals, awaiting-Partner-confirmation items, scoped record links and working navbar shortcuts across global/Partner views.
- Partner browsing/status search supports pagination beyond 100 records.
- History search/pagination run on the server, including old records, booking references, and literal wildcard characters, with tenant-scoped cursors.
- Clarified reservations, bank-account, recovery and audit labels. Show actual/agreed payout amounts, bank time, accepted FX, top-up FX/review notes, direct-adjustment before/after balances and attached proof.
- Replaced pasted Finance IDs with searchable scoped entry selectors.
- Implemented real reminder notification/outbox recording, counts, permission checks and retained request identity. Settled accounts/no recipients fail explicitly. Email queueing is distinguished from delivery.
- Synchronized navbar summaries after successful actions. Corrected mobile account badges/Partner selector overflow and verified EN/AR/PL/DE layouts and dark mode.
- Corrected revised-payout cancellation and state/owner-specific processing controls.
- Updated negative-balance diagnostics to distinguish negative balances without holds from over-reservation.
- Corrected future showcase seed instruction links, reference hashes, funding projections and protected destination storage.

## Existing local records

Two approved showcase top-ups had the correct credit but the wrong immutable operation source ID. Added scoped, amount-verified, append-only correction events; original operations/postings/requests were preserved.

One showcase booking claimed captured/applied Wallet funding with no financial postings or ledger at all. Reset the unsupported mutable projection to zero and opened a Finance evidence review. No cash, debt, payment or refund was invented.

The exact known plaintext showcase bank destination was replaced with a new encrypted pending revision. Existing requests retain their historical revision; operator verification is required before using the replacement. Maintenance did not send external recipient notifications.

The repair tool saved before/after evidence under `test-results/wallet-fixes-20261101/record-repair`. Counts/content fingerprints for financial operations, postings, ledger entries, deposit requests, payout requests and reservations matched before/after each repair. The final local read-only Wallet integrity check is clean with zero findings.

## Verification

| Check | Result | Local evidence |
|---|---|---|
| Wallet + relevant booking/cancellation regressions | 87 passed, 0 failed, 0 skipped | `test-results/wallet-fixes-20261101/regressions-complete/wallet-integration.log` |
| Money/permission unit checks | 7 passed | `test-results/wallet-fixes-20261101/unit-final.log` |
| Fresh API and web production builds | Passed | `test-results/wallet-fixes-20261101/browser-acceptance/api-build.log`, `web-build.log` |
| Authenticated browser journeys | 7 passed | `test-results/wallet-fixes-20261101/browser-acceptance/wallet-browser.log` |
| API/web TypeScript checks | Passed | `test-results/wallet-fixes-20261101/typecheck-api-final.log`, `typecheck-web-final.log` |
| Lint | Passed | `test-results/wallet-fixes-20261101/lint-final.log` |
| Localization extraction/audit | 9,106 messages; 286 components/pages; zero untranslated code findings | `test-results/wallet-fixes-20261101/i18n-final.log` |
| Current local Wallet integrity/readiness | Clean; latest active bank details readable and pending verification | `test-results/wallet-fixes-20261101/local-readiness-final.json` |

Browser evidence covers retained proof after a failed submission; reviewed approval; Finance transfer; bank destination/paid payout; booking checkout/capture; EN/AR/PL/DE, Arabic RTL and 320px layout; Admin/Partner dark mode; global configuration without a Partner; navbar queue navigation and exact record opening; foreign Finance payout and preview invalidation. Screenshots/traces are alongside the browser log.

Integration/browser fixtures used owned disposable `fp_test_wallet_*` schemas that were removed afterward. No business schema reset, destructive reseed, deployment, commit, or push was performed. The normal development `next-env.d.ts` content was restored after the isolated build.

This is Wallet-focused verification, not an all-project release certification or confirmation that an actual bank payment occurred. The execution host used Node 24.18.0; use the manifest's pinned runtime range for release verification/deployment. Receiving bank details, destination ownership, fee settings, FX, private storage/scanning, key backup, role/MFA settings and real email delivery remain operational prerequisites.

## Next review

Review Finance partner balances, ledger and payments next. Establish how debts are created and settled without duplicating Wallet cash, then review collections/reconciliation and the debtor desk, statements, and reports/settings.
