**Finance, Statements and Disputes — fixes and improvements, 2 November 2026**

The 22 findings from the 1 November audit are addressed. The additional improvements are implemented. The local application database is migrated and its financial integrity check is clean. No real bank payment, payout, ledger correction or statement-balance repair was posted during this work. Financial test writes used disposable schemas and fictional records.

**Finance: what changed**

| Finding | Corrected behavior |
| --- | --- |
| F1: false settlement overview | Finance receivables and payable credits come from net Finance balances for each agency and currency. Wallet deficits remain a separate view. Directory debtor filters use actual Finance debt. Failed overview reads display unavailable states. Empty review queues no longer claim that an audit passed. |
| F2: duplicate payment benefits | A shared payment-evidence register connects Finance payments, reviewed Wallet deposits and direct Wallet credits. Normalized references and available receipt fingerprints are checked against current and historical credit paths. Allocations cannot exceed a verified receipt, including concurrent requests. Separate actual payments with matching evidence require documented verification. |
| F3: payout bypass | When Wallet is installed, new direct Finance payouts are rejected whether or not the agency already has a Wallet row. The Finance payout choice opens the Wallet withdrawal workflow, preserving its reservations, eligibility, destination and proof controls. |
| F4: broken ledger filters | Accruals use the supported charge category and count actual charge entry types. Adjustments use the supported adjustment category. Ledger links open the advanced ledger automatically, and invalid filters receive a relevant validation message. |
| F5: stale agency balance | Agency switches invalidate previous balances and suspend dependent actions. Old refresh responses cannot overwrite a different agency's balance. A failed read shows an unavailable balance instead of another agency's amount. |
| F6: misleading settlement button | Wallet funding is labelled as Wallet funding. Partner Finance explains that existing Finance debt requires a verified Finance payment; topping up Wallet alone does not settle it. |
| F7: review notification destination | Review links select the review queue and exact booking. A resolved or unavailable booking review has an explicit empty-state explanation. |
| F8: false credit eligibility | Net credit, verified eligible credit, reserved source credit and unavailable net credit are separate. Unavailable net credit includes reserved amounts. The page explains applicable debt, dispute, review, reservation and account-review conditions. Payouts still require the Wallet checks and an approved destination. |

**Example of the new receipt allocation**

One real 100 USD receipt can fund a 60 USD Finance payment and a 40 USD Wallet allocation for the same agency. Enter the actual verified receipt total on the first allocation; choose that existing evidence for the second. The register prevents a third allocation beyond the remaining amount. Wallet fees and conversion apply to its allocated gross amount.

Direct Wallet credits identify receipt allocations by the saved financial operation. Two agencies can legitimately reuse a client request ID without sharing or losing an allocation. Replayed allocations must still match their original agency, currency and amount.

Reversing a Finance payment creates both the ordinary compensating ledger entry and an immutable release of its receipt allocation. Re-record the corrected payment against that existing evidence. Its original bank reference is preserved; the corrected Finance transfer can have its corrected transaction reference. A reversal does not manufacture a second receipt. Wallet recoveries keep their explicit recovery workflow and do not automatically release an incoming receipt for reuse.

**Statements: what changed**

| Finding | Corrected behavior |
| --- | --- |
| S1: estimated cash presented as received | Actual period collection records and their recorded settlement conversions supply the figures. Estimates are not receipts. Refunds retain their signs. Unconverted records are identified and excluded from settlement-currency totals. CSV collectors and currencies are labelled correctly. |
| S2: repeated bookings and misleading CSV | Each booking contributes once to tour/passenger statistics and the booking breakdown. Charge movements are separated from adjustments, credits and payments. CSV exports retain each accounting movement's type and sign, with booking statistics and collections included once per booking. Headers follow the interface language. |
| S3: changing issued details | Future statements save booking context at preparation, including actual period collections. The saved context is immutable and used for later views/exports; PDF references respect that saved context. Older statements without saved context explicitly identify their live historical context. Original financial lines remain frozen. |
| S4: rejected presets | Current-period presets end at the start of the current UTC day. They include completed UTC days and disable empty ranges at period boundaries. Preparation still enforces period length and overlap rules. |
| S5: mismatched permissions | Prepare, Issue/Void, Resolve/Reconcile and Partner response controls use their respective capabilities, including confirmation buttons. Finance adjustment entry points use finance.adjust. Statement staff can obtain the currencies needed by their permitted workflow. |
| S6: closure described as payment | Closed statements are described as accepted. A separate panel shows the current agency Finance balance when permitted, and related active cases when permitted. The current agency balance includes activity outside the statement period. Acceptance does not pay debt or close independent cases. Resolved-state instructions match the available actions. |

Historical snapshots were not invented. If a prepared statement's saved operational context needs changing, void the draft and prepare it again under the existing lifecycle rules. Existing issued financial history remains protected.

**Disputes: what changed**

| Finding | Corrected behavior |
| --- | --- |
| D1: notification faults | Case events are the transactional notification source. Each event has its own identity, so later updates are not suppressed by the opening notice. Eligible owners/staff are evaluated independently, preferences are respected, the actor is excluded, and booking assignment/access rules remain enforced. Links and titles describe the actual case workflow. Historic links are repaired; only demonstrable duplicate cards are archived, with original rows/read states retained. |
| D2: incorrect Inspect links | The server resolves the real agency, booking, parent statement or financial record. Statement-line cases open their parent statement. Collection inspection opens the related booking. Inspect buttons respect the destination module's permission. |
| D3: unsupported Wallet targets | Explicit Wallet deposit, transaction and withdrawal targets are supported with ownership checks. Finance transfer labels describe Finance records. Supported Wallet details can open an independent case for the actual record. |
| D4: duplicate upload retry | Stable upload IDs survive the web proxy. A retry of the same upload returns its original attachment; changing the evidence under that operation ID is rejected. Intentional separate submissions remain possible. |
| D5: unsupported encryption claim | Attachment wording accurately describes private storage, access controls and retained evidence. It no longer promises encryption that the application has not verified. Existing encrypted bank-destination controls remain intact. |

**Shared fixes**

| Finding | Corrected behavior |
| --- | --- |
| X1: agency lookup permissions | Statement/Dispute viewers can use the scoped agency selector without unrelated Partner-management rights. Finance debtor filtering still requires Finance access. |
| X2: filters after paging | Agency status and debtor filtering happen before paging/counting. Selected identity is kept separately from directory results. Bank evidence also supports server search/paging, so older receipts remain reachable. |
| X3: mobile overflow | Actions wrap, selectors and content stay within their containers, and tables/tabs retain internal scrolling. English and Arabic selected views measured 320px document width at a 320px viewport. Mobile dialogs, error recovery and a dark directory were also exercised. |

**Additional improvements delivered**

- **Readable case selection:** choose an agency, target category and searchable record. Booking references, guests and confirmed amounts; payment references; statement periods; collection amounts; and Wallet withdrawal amounts identify records. Statement search accepts a currency, an exact ID or a UTC date/month. Existing record links preselect the correct agency/target.
- **Clear dispute workflows:** statement-review objections and independent cases are explicitly explained as separate processes. Acknowledgement, investigation and actual money movements have separate outcomes.
- **Linked corrections:** an authorized resolver can link an existing adjustment, reversal or returned-payment credit belonging to the agency. This records the link and reason; it does not silently create a refund or ledger correction. Existing correction links cannot be replaced.
- **Responsibility and waiting:** eligible Admins can be assigned to active cases. The case displays its responsible Admin, last action, who is expected to respond and waiting time. Assignment changes remain in case history.
- **Escalation and reopening:** Partners can request escalation with a reason. Admins can reopen resolved/rejected cases with a reason; the one-active-case rule still applies. Earlier decisions remain in history.
- **Safe recovery:** case creation, case actions, assignment/correction links, attachments and messages use stable request identities. Changed payloads cannot reuse an operation ID. Forms retain values on errors and display feedback inside their dialogs. Existing Finance request identities and saved-versus-refresh-failed handling are retained.
- **Older conversation links:** a notification can load the actual linked message even beyond the newest 100 messages, while retaining shared/internal visibility checks. A control returns to the latest conversation.
- **Arabic defaults:** page labels, guidance, relevant validation messages and case-event wording have Arabic defaults. Registered page-copy coverage and placeholder preservation are tested. Saved company translations retain precedence; business names, references and user-authored evidence are displayed as recorded.
- **Settings guidance:** Finance payment methods are distinguished from Wallet receiving accounts and withdrawal routes.
- **Regression coverage:** repeatable Finance and browser runners are available through `pnpm test:finance` and `pnpm test:finance:browser`. Their writes stay in owned disposable test schemas. Wallet and Finance test migrations wait for each other to prevent concurrent migration deadlocks.

**Verification**

- 23 Finance integration test records passed, including shared receipt limits, Finance reversals, statement snapshots, notification preferences/audiences, case/upload/message replay, old-message access and bank-evidence paging.
- 88 Wallet/booking regression test records passed.
- 18 browser scenarios passed for Admin, Partner and permitted staff workflows, exports, case controls, mobile layouts, failed-save recovery and revisiting older message links.
- Two focused UI tests passed for proxy upload identity and Arabic coverage/placeholder preservation.
- API typecheck, API build, Web production build, lint and localization audit passed. The localization audit reported zero untranslated code findings.
- The local database reports no pending migrations. Financial integrity reported zero ledger projection mismatches and zero statement balance mismatches before and after the final local migration update.
- The final read-only Wallet inspection is clean, shared bank evidence has zero allocation-cap violations, and all six local migration checksums match the applied history.
- Owned test schemas were removed. Evidence is in `test-results/finance-fixes-20261102/`: `services-final/` (23), `wallet-final/` (88), `verified-final/` (18), and `verification-summary.json`. The development type-reference file was restored after the isolated production build.

**Database and operating notes**

Six forward migrations supply saved context, shared bank evidence and allocation caps/releases, case metadata, retry identities and final event notification rules. Checksums of migrations already applied locally were preserved; the last notification revision is a new forward migration.

Legacy payment references remain checked. File fingerprint checks use the evidence actually retained by the system; they cannot establish the contents of an unavailable historical receipt. An operator still verifies that real money reached the bank. Local tests do not certify production bank connectivity, email delivery, external storage encryption or every possible device.

The Wallet operator guide now includes shared Finance/Wallet payment evidence and corrections in section 15. The next teaching order is Wallet, Finance, Statements, then Disputes.
