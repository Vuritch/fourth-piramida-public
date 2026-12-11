# Wallet implementation and verification — 19 October 2026

## Delivered

Offline USD Wallet funding, published company receiving instructions, private payment proofs, Admin fee/FX review and approval, versioned global/Partner booking policy, booking/amendment reservations and captures, Finance-credit allocations/transfers, verified payout destinations, manual bank withdrawals, uncertain-outcome handling, bank returns, compensating recovery, audit/notifications, localized Admin/Partner workspaces and read-only integrity diagnostics.

The operating instructions are in [wallet-operator-guide.md](wallet-operator-guide.md); deployment prerequisites, endpoints, state machines and postings are in [wallet-technical-guide.md](wallet-technical-guide.md).

This continuation finished the implementation already present in commit `2d3c137`. No commits, pushes, resets, branch changes, business reseeds or deployments were performed. The local database already had `20261018080000_partner_wallet` and `20261018120000_partner_currency_requests` applied when inspected. This pass did not apply or rewrite either migration in that database.

## Corrections made during verification

- Published receiving methods now retain the `status` field needed by Partner forms; the earlier projection made all published methods disappear from the selector.
- Top-up review loads the configured rate and duplicate warnings. Upload size/type is checked before browser hashing; unchanged retries retain the same staged proof and request identity.
- Completed the request-detail actions for verified bank payment, revised terms, actual bank return, top-up correction and recovery application. Payment handover uses an Admin selector. Historical verified destinations can remain attached to an existing request without allowing a new request to select an obsolete destination.
- Notification links open the scoped request or activity. Partner-policy notification, audit and policy write now share a transaction. Configured email outbox failures no longer silently disappear after a financial commit. Private file retrieval happens after releasing the financial transaction.
- Deferred automatic full-cancellation posting no longer briefly restores all funding and then recovers the accepted fee. Funding stays in place until the charge is recognized; the final restoration is the correct remainder.
- Checkout includes the current booking's own existing reservation when explaining affordable pending edits. Restricted accounts keep their real balances visible. Finance-only movements show their actual amount instead of a misleading zero Wallet movement.
- Fixed mobile header, wallet tab and Admin-scope overflow. Preserved the selected Partner even when its ID is outside the current lookup page. Added Arabic/Polish/German defaults for the new UI and system audit reasons, while retaining user-entered identities/notes verbatim.
- Added missing Prisma relations for the two foreign keys that already exist in the applied SQL, including their actual names and NoAction behavior. No database migration is required for these declarations.
- Expanded read-only diagnostics to include orphan holds, settlement projection differences and mismatched operation links. Added repeatable owned-schema backend/browser runners, protected custom Next build output from lint/Tailwind source discovery, and corrected invalid global dark-mode selectors encountered by the production build.
- Updated the old settings fixture to include the Wallet notification category. Updated its accessibility regression to assert the current protected currency-change request flow, rather than a removed direct-edit currency field. Both obsolete expectations also failed against the pre-continuation HEAD snapshot. An input timing failure under simultaneous suite execution passed against that snapshot and under the final serial regression run; no editing/version protection was weakened.

## Verification results

Evidence directory for this run: `D:/fourth-piramida-ui-review/wallet-implementation-20261018/`.

| Check | Result | Evidence |
|---|---|---|
| Prisma schema validation | Passed | `final-db-validate.log` |
| Lint | Passed | `final-lint.log` |
| Forced workspace typecheck | 4/4 packages, 0 cached | `final-typecheck.log` |
| Forced workspace production build | 4/4 packages, 0 cached | `final-build.log` |
| Localization | 7,880 catalog messages; 257 components/pages; 0 untranslated code findings | `final-i18n.log` |
| Wallet built-in AR/PL/DE copy review | No missing Wallet-source default translations in the catalog | `wallet-copy-missing.json` |
| API unit tests | 211 passed, 0 failed | `final-unit.log` |
| Existing interface/input/auth/settings/audit/Partner-editing/catalog suites | 177 passed, 0 failed | `final-ui-regressions.log` |
| Focused Wallet + booking integration | 73 passed, 0 failed | `final-integration/wallet-integration.log` |
| Authenticated Wallet browser journeys | 5 passed | `browser/wallet-browser.log`, screenshots and traces |
| Full API integration | 384 passed, 15 failed entries; same 14 failed scenarios as recorded baseline, including the failed mail-suite parent | `full-integration/wallet-integration.log`, `full-integration-comparison.json` |
| Existing local Wallet integrity | Read-only; clean; no findings | `local-integrity-read-only.log` |

The full integration result is **not** an all-project pass. Its failing scenarios match `round3-fixes-20261018/integration-all.log` by test name; the comparison records no newly failing scenarios. They cover retirement/draft expectations, notification catalog assertions, operational-completion fixture expectations, content/localization counts and publishing, voucher privacy assertion, statement counts, mail-drain timing, Partner-auth expectations and seed isolation/FX. They remain separate release work. Wallet implementation does not certify that these older issues are harmless.

The aggregate interface count is one combined run; the operational subset is not added again. Node integration totals include enclosing tests. Browser evidence uses actual sessions, application routes, the BFF and PostgreSQL rather than a substitute wallet component fixture.

## Acceptance evidence map

IDs refer to the approved implementation brief. Grouped scenarios in the source cover multiple criteria. “Review” below identifies contract/state-machine verification beyond the explicitly exercised examples; it does not imply every permutation was independently tested.

| Criterion | Evidence and scope |
|---|---|
| WAL-01 Receiving methods | Real API publication and Partner-visible instructions; integration version edits; review of publish/disable/reorder schemas and UI. |
| WAL-02 Historical instructions | Foreign deposit retains its original method revision after Admin edits; review of explicit previous-instructions acknowledgement and revision foreign key. |
| WAL-03 Protected uploads | HTTP private PDF upload, Admin download and cross-Partner rejection; browser receipt upload/retry. JPG/PNG signatures, MIME/size bounds and production scanning reuse the shared protected storage contract. |
| WAL-04 Pending proof/zero credit | Receipt claim and zero-balance assertions before approval; failed browser submission retains one staged proof. Existing retention excludes claimed receipts. |
| WAL-05 Approval replay | Parallel real HTTP approval retries, unchanged replay, changed-payload conflict and one operation/credit. |
| WAL-06 Competing decisions | Controlled concurrent approvals; transaction lock and version/state review for approve/reject. |
| WAL-07 Atomic audit | Actual PostgreSQL failure trigger rejects audit insertion; request, journal and balance roll back. |
| WAL-08 Rejection/withdrawal | Strict terminal-state/zero-posting paths reviewed; withdrawal UI and scoped action authorization. |
| WAL-09 Duplicate evidence | Fingerprint/reference matching, warning/read context and explicit approval acknowledgement reviewed; no Partner access to cross-company duplicate details. |
| WAL-10 Fees/FX | Explicit zero-fee rejection and foreign gross 95/fee 5/net 90 at 0.9 → USD 100. Shared exact-decimal unit checks. |
| WAL-11 Frozen credit | Later FX and method revision leave approved USD credit unchanged. |
| WAL-12 Policy | Real first-submission Required enforcement and older request resubmission grandfathering. |
| WAL-13 Initial funding | Actual lifecycle reserves USD 100 with submission and captures on confirmation; checkout browser journey. |
| WAL-14 Waiting edits | Increasing travelers adjusts hold; insufficient balance rolls back fields and preserves the old reservation. |
| WAL-15 Capture/release | Confirmed capture once, changes-request release, existing opening/closing/withdrawal regressions and state-path review. |
| WAL-16 Amendments | Replacement/withdrawal release delta; approval captures increase; decrease restores only after approval. |
| WAL-17 Confirmed commitment | Pending amendments preserve actual confirmed travelers/terms and confirmed capacity; existing controlled booking races. |
| WAL-18 Collection examples | Actual lifecycle/collection/completion services prove USD 0/60/100/150 → Wallet costs 100/40/0/0 and Finance credit 0/0/0/50; completion replay. |
| WAL-19 Exceptions | Full cancellation fee 30 → restore 70; partial remaining 50 + fee 10 → retain 60; no-show fee 20. Existing paid-extra/cancellation integration coverage retains consumed-extra rules. |
| WAL-20 Non-USD | Confirmed EUR 90 at 0.9; later rate 1.1 and same-currency EUR 54 collection still restore USD 60 at the frozen rate. |
| WAL-21 Recognized posting/replay | Repeated completion is idempotent; operational completion stays separate. Later collection reversal requires existing explicit financial review before Wallet correction. |
| WAL-22 Finance transfer | Verified credit allocation/zero-fee bridge; full backend transfer and partial USD 20 of USD 30 browser transfer. |
| WAL-23 Eligibility/offsets | Ambiguous credit unavailable until verified; same-currency debt blocks; explicit offset preserves net ledger total; dispute/hold/review filters inspected. |
| WAL-24 Allocation race | Simultaneous Finance transfer and withdrawal allocate the same credit to one winner only. |
| WAL-25 Destinations | Encryption/reveal checks, new revision awaiting verification, original payout destination preserved, safety revocation blocks approval. |
| WAL-26 Overspending | Competing reservations have one successful result; bank payout reserves then releases correctly. |
| WAL-27 Ownership | Approve/start/unknown owner checks, revised terms cannot skip consent; authorized handover route/state reviewed. |
| WAL-28 Paid outcome | Real API-backed browser finalization with bank proof, reference, actual amount/currency/time; source-specific posting and Finance bridge checks. |
| WAL-29 Uncertainty | Unknown outcome retains hold, cancellation fails; normal cancellation releases; verified-failure path reviewed. |
| WAL-30 Lost response | HTTP top-up replay and payout paid replay record one internal outcome; proof/request identity retained in the form. |
| WAL-31 Cross-currency/revision | Pending terms keep old hold, fresh Partner consent adjusts it; USD→EUR fee 2 + 0.5%, stale-rate preview rejected, accepted EUR 126.75 terms preserved after another rate change. |
| WAL-32 Recovery | Recognized collection reversal after spending recovers USD 20, creates USD 80 residual debt once and restricts outgoing. Top-up correction preserves existing holds. |
| WAL-33 Compensations | New deposit does not repay debt automatically; explicit identified application resolves it. Full returned company overpayment cannot profit Partner; foreign return uses accepted FX and retains original fee. |
| WAL-34 Authorization | Real sessions test unauthenticated/wrong-role/cross-Partner/cross-origin/suspended-company boundaries; browser uses the real authenticated BFF. |
| WAL-35 Browser journeys | Top-up failure/retry and Admin approval; Finance transfer, verified bank destination and offline payout; booking source selection/submission/confirmation. |
| WAL-36 Interface | Loaded Wallet content verified in EN/AR/PL/DE; Arabic RTL and 320px no-document-overflow; keyboard focus; Admin/Partner mobile dark-mode toggles/screenshots. Not a claim of full WCAG certification. |
| WAL-37 Pagination | 1,001 Wallet history records traversed without duplicates/truncation; exact total and cross-company cursor rejection; existing 1,001-booking search regression. |
| WAL-38 Existing guarantees | Focused and combined interface regressions pass. Full API integration retains its documented baseline failures; no release-wide success is claimed. |

## Browser artifacts

Saved screenshots include `admin-wallet-desktop.png`, `partner-wallet-desktop.png`, `admin-payout-paid.png`, `partner-booking-wallet-checkout.png`, `partner-wallet-en.png`, `partner-wallet-ar.png`, `partner-wallet-pl.png`, `partner-wallet-de.png`, `admin-wallet-mobile-dark.png` and `partner-wallet-mobile-dark.png`. Each journey also has a Playwright trace under `browser/browser-results/`.

## Cleanup and boundaries

Owned test-schema cleanup is recorded in the `schema-cleanup.json` files. Tests use local `fp_test_wallet_*` schemas, separate ports 4107/3107 and ignored `.next-wallet-verification` output. No business schema was reset, reseeded or migrated by this pass; the only normal-database checks were read-only migration inspection, integrity and fixture-reference inspection.

Fourteen early verification receipt files were confirmed by exact fictional content and zero references in the business FinanceReceipt table, then moved reversibly to the external evidence directory `recovered-fixture-proofs`. New runs explicitly use an isolated `DOCUMENT_LOCAL_DIR`. No business receipt was moved or deleted.

Generated `next-env.d.ts` is restored after verification to normal project route-type paths. Generated builds, local traces, private proofs and database connection data are not part of the proposed source changes.

## Rollout limits

No deployment, online card processing, automated bank execution or real bank-account verification was performed. Production still needs its real receiving details, fee routes, verified destinations, encryption/key backup, private storage/scanning, mail delivery and a runtime role that cannot bypass financial guards. The full integration baseline failures need separate assessment before a production release. Start with Optional Wallet policy and review real operational readiness before making Wallet mandatory.
