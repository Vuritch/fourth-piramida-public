**Finance, Statements and Disputes — audit, 1 November 2026**

**Decision: fix the confirmed issues below before treating these three pages as ready for Admin training.** The underlying ledger and statement arithmetic passed the current local integrity check, but that does not make the page summaries, action controls or notifications correct. This is an audit report; no application fixes, financial-record repairs, migrations of the application database or deployments were performed.

**Scope and evidence**

Reviewed the current Admin and Partner workspaces, their API routes and services, accounting guards, permission rules, statement exports, dispute attachments/messages/notifications, search/pagination and their Wallet boundary. Browser checks used the production build from the completed Wallet work; embedded source maps confirm that its Finance, Statements and Disputes components exactly match the current source.

The existing Finance regression selection passed 13 test records across eight requested files. It covers immutable ledger directions/currencies, actual customer-collection settlement cases, payment terms, statement freezing and period guards, reconciliation, tenant separation, case states, shared/internal evidence and statement notifications. Targeted service/browser probes below reproduce additional defects that those existing tests did not cover. A successful defect-reproduction probe means the bug was observed, not fixed.

The application's read-only integrity check returned **0 ledger-summary mismatches and 0 statement-balance mismatches**. This checks mathematical consistency, not whether an operator entered the same real payment twice or whether a UI field represents actual cash.

Financial writes during this audit used separately owned, disposable local test schemas and fictional users/payments. Background jobs were disabled; email delivery was disabled by configuration. Existing application balances, payments, statements and disputes were not changed.

**Priorities**

- **P1:** financial reporting or control error; address first.
- **P2:** broken operation, misleading status, permission, navigation or reliability defect; address before training.

**Finance — confirmed findings**

**F1 · P1 · The overview can call real Finance debt “All Settled.”**

The overview's “Platform Receivables & Debt Risk,” debtor count, agency “Settled” badges and debtor filter are driven by the Wallet negative-balances endpoint. They do not aggregate ordinary positive Finance ledger balances. Reproduction: an agency owed 100.00 USD in Finance, had no negative Wallet balance, and the Finance overview displayed “All Settled.” An API failure is also silently retained as absent/old data, which can leave reassuring zero/green labels visible. “Audit Passed” similarly means only that the currently loaded pending-review count is zero; it is not an audit result.

**Change:** show Finance receivables/payables by currency, show Wallet deficits separately, and represent loading/failure explicitly. Replace “Audit Passed” with a factual queue status. Do not add different currencies into an unsupported USD total.

Evidence: `finance-workspace.tsx:242`, `:273`, `:1599`, `:1960`; `F-overview-false-settled`, `F-missing-finance-receivable` probes.

**F2 · P1 · The same bank-payment evidence can credit both Wallet and Finance.**

Wallet duplicate checks cover direct Wallet credits and Wallet deposit requests, but Finance transfers are outside those checks. Finance transfers do not warn about a bank reference already credited in Wallet. Reproduction: the same reference credited Wallet by 100.00 USD and also recorded a 100.00 USD Finance payment; Finance debt became zero while the agency retained 100.00 USD Wallet cash. If these are two recordings of one actual transfer, the same cash has provided two benefits. This is a missing cross-system control; it does not prove such a duplicate exists in the application database.

**Change:** link both workflows to shared payment evidence and allocated amounts. Warn/block duplicate use appropriately, while supporting deliberate split allocations or independently verified separate payments. A new request UUID alone is not proof of a new bank payment.

Evidence: `wallet-funding.ts:7`, `partner-money-transfer.service.ts:87`; `F-cross-page-duplicate-evidence` probe.

**F3 · P1 · Payout protections depend on whether a Wallet row happens to exist.**

The Finance transfer service blocks direct payouts only when Wallet is installed **and** the agency already has a `partner_wallets` row. Reproduction: an agency with an unresolved dispute and 0 eligible Finance credit could record a 20.00 USD direct payout without a Wallet row or reserved Finance allocation. Creating its Wallet row caused the same route to reject further payouts and require the Wallet withdrawal workflow. The UI nevertheless offers that rejected payout form to Wallet-enabled agencies.

**Change:** apply one deliberate payout policy consistently. Route new withdrawals through the reservation, eligibility, destination and bank-evidence workflow. If a historical-recording exception is needed, make it explicit and narrowly controlled. Replace dead-end payout buttons with the supported withdrawal action.

Evidence: `partner-money-transfer.service.ts:111`; `finance-workspace.tsx:690`, `:1105`, `:2166`; `F-payout-without-wallet-row`, `F-payout-with-wallet-row`, `F-payout-form-dead-end` probes.

**F4 · P2 · Two ledger filters send values the API rejects.**

The UI sends `BOOKING_ACCRUAL` and `MANUAL_ADJUSTMENT` as the ledger `kind`. The API accepts `CHARGE` and `ADJUSTMENT` instead. Both UI values returned HTTP 400 in the audit. The Accruals count also uses a nonexistent `BOOKING_ACCRUAL` ledger type, so it can show zero despite real charges.

**Change:** map UI buckets to the API contract and actual ledger types. Use resource-specific validation messages instead of the generic settlement-currency error.

Evidence: `finance-workspace.tsx:1474`, `:1486`; `commercial-fx.routes.ts:179`; `F-invalid-ledger-filter-values` probe.

**F5 · P1 · A failed agency switch can display the previous agency's balance.**

The balance loader does not clear or invalidate the previous balance when a new agency starts loading. Reproduction: Agency A displayed 100.00 USD; switching to Agency B with a failed balance request changed the heading to B but retained A's 100.00 USD. B's actual balance was 27.00 USD. Actions can still be opened using that stale display.

**Change:** bind balances and refresh results to the exact agency/request generation; clear or visibly suspend stale amounts and posting actions while loading or after failure. Apply the same scope checks to mutation-triggered reloads.

Evidence: `finance-workspace.tsx:395`, `:423`; `F-stale-agency-balance` probe.

**F6 · P1 · “Top Up Wallet & Settle” promises a Finance settlement it does not perform.**

The Partner Finance page sends debtors to Wallet using that label. A Wallet top-up increases Wallet cash; it does not automatically reduce an existing Finance ledger debt. The wording can lead a Partner to pay into the wrong workflow and can encourage the duplicate recording described in F2.

**Change:** give a clear Finance-payment instruction/proof workflow or supported explicit allocation action. Keep a Wallet top-up labelled as a Wallet top-up. Do not imply an automatic debt settlement.

Evidence: `finance-workspace.tsx:1124`; separate funding and transfer posting implementations.

**F7 · P2 · Financial-review notification links do not select the review queue.**

Notifications resolve to `/finance?tab=reviews&bookingId=...`. The workspace does not handle `reviews` in its tab effect, starts the overview at Agencies, and reads the booking query without using it to locate the review. The user reaches the general desk rather than the intended review.

**Change:** honor the review tab and exact booking context, preserve agency scope, and show a clear result if the review is already resolved or inaccessible.

Evidence: `notification.service.ts:109`; `finance-workspace.tsx:143`, `:156`, `:236`.

**F8 · P2 · Net Finance credit is labelled verified and eligible without checking eligibility.**

The main credit card is based on a net ledger balance, while the text says “Verified commercial credit surplus eligible for upcoming bookings or payout.” Reproduction: the page displayed that claim while the Wallet service reported 0.00 USD eligible credit. Verification, reservations, review holds and disputes can make a negative net balance unavailable for withdrawal.

**Change:** distinguish net credit, verified/unreserved eligible credit and blocked amounts/reasons. Use the same eligibility rules across the pages.

Evidence: `finance-workspace.tsx:294`, `:1089`; `wallet-finance.ts:28`; `F-credit-availability-label` probe.

**Statements — confirmed findings**

**S1 · P1 · Estimated guest collections are displayed as actual cash received.**

The summary, excursion table and CSV use expected Fourth Piramida collection or declared Partner collection fields instead of actual collection records. Reproduction: a booking had **zero collection records**, yet the statement displayed **160.00 USD Guest Cash Collected**. It started from an 80.00 estimate and repeated it for two ledger lines. Foreign-currency statements also relabel the unconverted source field with the statement currency; the CSV hard-codes “USD.”

**Change:** obtain recognized actual collections and their frozen conversion, keep estimates explicitly labelled, and state collector/currency correctly. Never create a receipt or cash collection merely to make this display agree.

Evidence: `statement-workspace.tsx:807`, `:947`, `:2265`; `S-estimates-and-double-counts`, `S-export-misleading-columns` probes.

**S2 · P1 · Tours/passengers are counted per ledger line, and the CSV calls every absolute movement “Tour Cost.”**

One booking can have a charge, collection credit, adjustment and reversal. The summary increments its tour and passenger counters for each linked line. Reproduction: one booking with two adults appeared as two tours and four passengers. The CSV exported a 100.00 debit and a 20.00 credit as 100.00 and 20.00 “Tour Cost.” The payment-summary code also checks names such as `PAYMENT` rather than the actual `PARTNER_PAYMENT` ledger type.

**Change:** group excursion statistics once per booking; keep accounting movements separately typed and signed; use actual commercial charge fields for costs. Keep reversals and general payments out of tour counts.

Evidence: `statement-workspace.tsx:798`, `:927`; same summary/export probes.

**S3 · P2 · Issued statement details contain mutable booking data.**

Financial line amounts are frozen, but names, passengers, hotel/room, tour details and estimate fields are fetched from the current Booking/Product at read time. Reproduction: changing a booking after issue changed the issued statement's displayed guest and adults from two to four, while its frozen movement stayed 100.00. A later export can therefore differ from what an Admin or Partner previously reviewed.

**Change:** snapshot the intended operational statement fields for future statements. Clearly distinguish any live contextual information. Do not fabricate historical snapshots for old statements where the original values were not retained.

Evidence: `partner-statement.service.ts:132`, `:198`; `S-live-booking-enrichment` probe.

**S4 · P2 · MTD, QTD and YTD presets produce a period the API refuses.**

All three use tomorrow as the exclusive end. The API requires a completed period ending no later than now, so these presets fail. The Current Month preset was reproduced through the UI and returned the completed-UTC-period error.

**Change:** use completed UTC boundaries with accurate labels and disable empty ranges, or provide a separate non-issued current-period preview. Preserve the exclusive-end rule.

Evidence: `statement-workspace.tsx:893`; `partner-statement.service.ts:162`; `S-preset-rejection` probe.

**S5 · P2 · Staff action buttons do not consistently match API permissions.**

Issue and Resolve entry points and the workflow confirmation button check `statements.respond`; the prepare submit button derives a permission from an unrelated action state and normally also checks `statements.respond`. Reproduction: a staff user with view/prepare/issue/resolve could issue a consistent statement through the API (HTTP 200), but had no Issue button and no prepare submit button. Finance also has inconsistent adjustment entry-point permissions: an ungated header action and a primary action checking `finance.record`, while the API/form use `finance.adjust`.

**Change:** use an explicit permission map per action, matching the backend. Apply it to entry points and final confirmations. The API capability checks remain necessary; UI visibility is not authorization.

Evidence: `statement-workspace.tsx:1968`, `:2008`, `:2810`, `:2990`; `finance-workspace.tsx:1003`, `:1112`, `:2542`; `S-staff-capability-mismatch`, `F-adjustment-permission-mismatch` probes.

**S6 · P2 · Closed statements are described as settled/audited even when money is still owed.**

Acceptance correctly closes the acknowledgement workflow; it does not post a payment. The UI calls closed statements “Settled & audited.” Reproduction: a Partner accepted a statement, status became CLOSED, and the ledger still showed 80.00 USD owed. An independent case on one of its lines also remained OPEN. These independent states are legitimate, but the current wording hides the distinction.

**Change:** label acceptance/closure accurately; display payment position and related active cases separately. Never clear debt automatically just because a statement was accepted. Also correct the RESOLVED-state guidance, which offers a “submit a dispute note” option that the lifecycle/UI no longer provides in that state.

Evidence: `statement-workspace.tsx:1545`, `:1957`, `:2050`; `S-closed-is-not-paid`, `S-separate-case-independent` probes.

**Disputes — confirmed findings**

**D1 · P2 · Notifications have competing producers, broken links and inconsistent audiences.**

The database produces `DISPUTE`/`DISPUTE_EVENT` notices and the service produces separate lowercase `dispute` notices. Reproduction: one opening generated two Admin notices. A Partner who muted DISPUTE still received the application notice. With a muted owner, an eligible staff member received a request notice but missed the later resolution notice because application notices reuse the dispute ID and conflict with the earlier notice. Lowercase application notices retain `/disputes/ID` or `/partner/disputes/ID`; the workspace needs `?id=ID`, and the current normalizer only resolves the uppercase source form. Some generic case notifications are also incorrectly titled “Statement dispute.”

**Change:** use one event-based producer and stable per-event identity, evaluate each recipient's preference/capability/assignment independently, exclude the actor, and emit supported links and target-specific wording. Preserve old evidence/read states when addressing demonstrable historic duplicate cards.

Evidence: `dispute.service.ts:144`, `:217`; migration `20260930000000_independent_disputes:75`; `notification.service.ts:111`; notification probes in `service-findings.json`.

**D2 · P2 · “Inspect” links do not resolve the actual target.**

For STATEMENT_LINE, the UI uses the line ID as `statementId`; the audit link returned HTTP 404. Payment/payout/adjustment links use `?search=UUID` without agency scope, while Finance reads `transferId`/`entryId` and partner context. Booking inspection similarly uses `search` instead of its supported exact-booking query. Collection cases have no equivalent direct context action.

**Change:** resolve the parent statement/booking/agency and exact financial record on the server. Generate typed, scoped links for each target and show readable references alongside IDs.

Evidence: `dispute-workspace.tsx:1638`, `:1665`, `:1693`; `finance-workspace.tsx:144`; `booking-table.tsx:575`; `D-line-statement-link` probe.

**D3 · P2 · The dispute form describes Wallet payments that its API cannot target.**

“Partner Bank Payment” describes a Wallet top-up, but PAYMENT/PAYOUT targets are resolved only from legacy `partner_money_transfers`. Wallet deposits, direct credits and withdrawal records use other tables. Reproduction: an existing Wallet credit submitted as PAYMENT was rejected as “target not found.”

**Change:** either add explicit Wallet target types with ownership checks, or accurately restrict the existing labels and provide a documented Wallet case path. Avoid mapping unrelated UUIDs across record types.

Evidence: `dispute-workspace.tsx:232`; `dispute.service.ts:40`; `D-wallet-target-support` probe.

**D4 · P2 · Retrying an evidence upload after a lost response stores a duplicate.**

Every upload gets a fresh file key and attachment row. The UI retains the file after a network failure. Reproduction: the first request saved successfully but its browser response was dropped; retrying the same file left two permanent attachment records.

**Change:** use a stable upload-operation identity or an explicit saved/uncertain reconciliation step. Do not deduplicate all intentional repeat submissions blindly; identify retries of the same operation.

Evidence: `dispute.service.ts:277`; `dispute-workspace.tsx:722`; `D-upload-retry-duplicate` probe.

**D5 · P2 · The UI promises attachment encryption the application does not enforce.**

The upload area says “immutable encryption” and the success message says “safely encrypted.” Local storage writes the supplied bytes directly, and the S3 write does not request or verify an encryption setting. Private authenticated download, immutable metadata and malware scanning are different properties. This finding does not establish that an externally configured production bucket lacks encryption; that setting was not audited.

**Change:** use verifiable wording such as privately stored unless encryption is explicitly implemented/enforced and operationally checked. Keep the existing access restrictions and evidence history.

Evidence: `dispute-workspace.tsx:745`, `:1915`; `booking-document-storage.ts:55`, `:103`, `:184`.

**Shared page issues — confirmed findings**

**X1 · P2 · Valid Statement/Dispute staff cannot use the agency selector without an unrelated permission.**

The shared Partner lookup does not accept statement or dispute viewing capabilities. Reproduction: one staff role could read Statements and Disputes (HTTP 200) but received HTTP 403 from the Partner lookup. Agency selection is required for much of the Admin Statements UI.

**Change:** provide a suitably scoped lookup for each workspace capability. Do not require broad Partner-management access merely to select an agency the user can already view in a statement or case.

Evidence: `packages/access/src/policy.ts:80`; `X-lookup-capability-mismatch` probe.

**X2 · P2 · Agency status/debtor filters run after paging.**

Finance, Statements and Disputes filter the loaded lookup page in the browser rather than asking the server for the filtered result set. A valid suspended agency or debtor on a later lookup page can appear absent; displayed totals still describe the unfiltered lookup. Selected-ID pinning can further mix a selected item with the current page.

**Change:** filter before paging/counting on the server, reset cursors on filter changes, and preserve the selected identity separately. For Finance debtor filtering, also correct F1's source of debt.

Evidence: `finance-workspace.tsx:273`; `statement-workspace.tsx:636`; `dispute-workspace.tsx:750`; `use-paged-lookup.ts:16`.

**X3 · P2 · The three pages overflow narrow screens.**

At a 320px viewport, the audit measured root widths of 335px for Finance, 383px for Statements and 328px for Disputes in English. Arabic Statements measured 370px. These are document-level overflow measurements, distinct from intentional scrolling inside a table. Toolbar actions, agency selectors, filters and long context headers need containment/wrapping.

**Change:** constrain selectors and identity lines, wrap action groups, and keep tab/table scrolling inside their own containers. Verify selected and directory views, dialogs, long names, RTL and dark mode.

Evidence: `X-responsive-layouts` and six `*-320.png` screenshots in the audit evidence directory.

**Improvements and product decisions — separate from the confirmed bugs**

- Replace raw “Target Record UUID” entry with tenant-scoped searchable selectors and open-case buttons on the originating record. Show booking references, transfer references, statement periods and target amounts.
- Make the two dispute processes clear: statement-review DISPUTE/RESOLVE and an independent dispute case are separate today. Independent case resolution records a decision/note and does not automatically change a ledger entry, refund money, pay a bank or close the statement. Link the case, resolution and any authorized financial correction explicitly.
- Add case ownership, last-action time and useful waiting/age indicators if more than one Admin handles investigations. A reopening/escalation policy would make rejected/resolved disagreements easier to handle without losing history.
- Complete translation coverage. In the enabled-Arabic audit setup, numerous new Finance/Statement/Dispute labels remained English. A passing translation-wrapper audit does not prove a complete, reviewed translation pack. A production custom language package may change that result; its content was not certified here.
- Improve failures and retries: retain useful form data, show errors inside the relevant dialog, distinguish a confirmed save followed by a read failure from an unsaved operation, and let users reload uncertain results. Extend the same discipline to case creation, attachments and message history/deep links.
- Keep the transfer/adjustment, payment-method and receiving-bank concepts separate. Finance payment-method capabilities do not configure Wallet receiving-account instructions or payout corridors.
- Add targeted regressions for the findings in this report. Existing green tests did not cover these UI/API contracts, duplicate-evidence boundaries or all recipient combinations.

**What passed and should be retained**

- Exact, immutable ledger entries with separate currencies and compensating reversals.
- Within-operation request identity protections and balance/allocation checks exercised by the existing regressions.
- Real collection settlement behavior, including differing collected/owed amounts and currency conversions in the selected regression suite.
- Statement frozen financial lines, arithmetic, overlap protection, stale-snapshot issue rejection, issued-period posting guards and audited reconciliation.
- Backend tenant restrictions, the one-active-case constraint, permitted state transitions and shared/internal evidence separation in the selected tests.
- Current statement lifecycle notification regressions, which passed; the independent Disputes producers are the problematic family described in D1.
- Authenticated statement PDF preparation/download worked locally. This verifies delivery and a valid PDF response, not every production storage/renderer configuration or a visual layout certification.
- Partner acceptance closed the acknowledgement without erasing the 80.00 USD debt. Preserve this accounting behavior and correct the misleading wording.

**Recommended work order**

1. Fix F1/F2/F3/F5/F6 and S1/S2: real debt visibility, duplicate-payment protection, consistent payout enforcement, agency isolation and accurate statement figures.
2. Fix eligibility labels, ledger filters, permission/lookup contracts, historical statement context and period presets.
3. Fix Disputes notification ownership, preferences, staff audiences, links, Wallet target coverage and upload retries.
4. Finish mobile layouts, truthful wording, translations and the usability improvements selected by the company.
5. Verify the corrected Admin and Partner journeys, then write the three guides in **Finance → Statements → Disputes** order, after the Wallet guide.

**Verification location and limits**

Evidence is under `D:/project/test-results/finance-statements-disputes-audit-20261101/`: baseline integration log; service findings; browser findings/traces/screenshots; exported fictional CSV/PDF; local read-only integrity result; source/build match; and owned-schema cleanup records. Browser probes intentionally assert and record current faulty behavior where appropriate. They must be rewritten to require corrected behavior when fixes are made.

This is a code, local database and Chromium audit of the stated pages and connected workflows. No real bank, production deployment, outbound notification delivery, production object-storage configuration, physical-device behavior or multi-hour load was certified. No list of checks can guarantee that every possible defect has been found.
