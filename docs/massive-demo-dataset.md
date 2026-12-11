# Massive meeting demonstration dataset

Created on 9 November 2026 for the local Fourth Piramida app. The historical window is **February–November 2026**, with upcoming bookings extending into January 2027. All guests, agencies other than the preserved profiles, cash movements, bank details and evidence are fictional.

The active database now contains **393,874 rows across the application tables**. The previous business dataset is absent from the active schema. Its inactive schema and original environment settings remain available for recovery. No remote database or deployment was changed.

## Preserved and new logins

The original admin **test@gmail.com**, Test 1 **test1@gmail.com**, and Finance Lab **finance.lab@fourthpiramida.com** retain their exact credential records. Their company identifiers and security settings are preserved. There are four login accounts in total: the original three and one new Partner account.

The new Partner is **Oasis Premier — Settled Demo**, email **settled.demo@fourthpiramida.test**. Its generated password is stored outside Git in [new-partner-login.txt](D:/project/.local/massive-demo/new-partner-login.txt).

| Partner login | Warning option | Wallet USD | November Finance USD | Overdue USD | Warning |
|---|---|---:|---:|---:|---|
| finance.lab@fourthpiramida.com | ON | -216,607.48 | 120,020.50 | 216,607.48 | Visible |
| settled.demo@fourthpiramida.test | ON | 25,198.66 | 120,321.52 | 0.00 | Hidden |
| test1@gmail.com | OFF | -112,569.34 | 117,836.53 | 112,569.34 | Hidden |

Test 1 has settled earlier months and unpaid October debt, with the warning OFF. Finance Lab has unpaid September/October debt and the warning ON. Oasis has all previous months settled and a positive Wallet; its enabled warning remains inactive. Each has nine closed historical months, represented by 45 original-currency monthly snapshots, plus open November activity.

## Data volumes

| Area | Records |
|---|---:|
| Booking records | 23,958 |
| Tours | 240 |
| Partner profiles | 120 |
| Financial ledger entries | 43,281 |
| Monthly settlement snapshots | 1,539 |
| Monthly repayment allocations | 663 |
| Wallet operations | 2,154 |
| Wallet journal lines | 6,807 |
| Guest collections | 8,454 |
| Statements | 543 |
| Frozen statement lines | 40,236 |
| Disputes | 243 |
| Chat conversations | 42 |
| Chat messages | 11,298 |
| Notifications | 14,882 |
| Audit events | 11,732 |
| Synthetic email history | 2,000 |
| Partner groups | 18 |
| Access roles | 20 |
| Staff invitation examples | 80 |
| Promotions | 40 |
| Booking amendments | 94 |
| Frozen commercial revisions | 6 |
| Collection confirmations | 36 |
| Booking documents | 96 |
| Finance receipts | 291 |
| Deposit requests | 90 |
| Withdrawal requests | 50 |
| Deduction requests | 18 |
| Payout destinations | 24 |
| Fictional FX observations | 1,128 |
| Scheduled tour-language slots | 9,360 |

The 240 tours include published, draft and archived products, licensed covers, four-language content, adult/child/infant prices, optional services charged by booking/passenger/unit, age-specific extra prices, partner price overrides, required passenger fields, document policies, seasons, scheduled departures, blocked/on-request dates, suspended availability, audience rules and promotions. Search for **SHOWCASE_002** and the other SHOWCASE products to inspect the additional catalogue variations.

## Meeting walkthrough

1. Open [the admin workspace](http://localhost:3000), then Bookings. Compare the larger partner names: Finance Lab is red while its warning is active; Test 1 is not highlighted. Use the example links below to inspect detailed histories.
2. Sign in as **Finance Lab**. Open Wallet, Finance and Tour Catalog. The persistent negative-wallet warning is visible, and booking submission remains available. Finance starts on November. Choose Previous Month, Specific Month, Custom Date Range or All History to inspect the historical movements.
3. In Finance → Payment Terms, show the current-month card and the additional overdue card. September/October debt retains its original currency and month. Wallet credits and reversals are linked to the old-month repayment allocations.
4. Sign in as **Test 1**. Its Wallet is negative and overdue is visible, while the optional warning stays hidden.
5. Sign in as **Oasis**. Previous months are paid, Wallet is positive, and Payment Terms displays the current-month card without an overdue card. Its Wallet contains withdrawal states and deductions that can be reviewed.
6. Review approvals, price-changing amendments, partial/full cancellations, guest restorations, required documents/waivers, pickups and guest collections. Pending requests are usable examples; approval/rejection/cancellation flows use the application's normal services.
7. Browse Statements, Disputes, Chat, Reports, Notifications, Email Center, Audit, Partners, Groups and Users & Roles. Each workspace has substantial supporting records.

Month-end debits post after the last day has fully ended. A February settlement therefore appears in Wallet at the start of March; Finance history attributes the clearing movement to its February sources. Historical obligations are transferred once, and overdue is part of Wallet debt rather than another charge. Finance filters use Africa/Cairo; statements retain the application's existing completed-period contract.

## Covered workflow examples

Bookings include all eight approval statuses, completed and upcoming services, children/infants, multiple currencies, partial/full guest collections, missing hotel/room/documents, uploaded/replaced/removed documents, waivers, assigned/unassigned pickups, cancellations, historical legacy no-shows, financial review, and shared/internal messages. Current non-attendance continues through the cancellation workflow.

Amendments include pending/applied/rejected/withdrawn/invalidated requests, price-changing passenger increases, revised requests, frozen accepted commercial revisions, and cancellation that supersedes an outstanding request. Restorations include pending/approved/rejected/withdrawn requests and partial/full owner restoration. Guest-collection confirmations include pending, approved and cancelled proposals, with real sample receipts.

Wallet examples include pending/approved/rejected/withdrawn/reversed deposits; pending/approved/processing/reconciliation-required/failed/rejected/cancelled/paid withdrawals; revised terms awaiting Partner consent; returned payout funds; bank fees; deductions awaiting confirmation, approved or declined; and verified/pending/revoked/archived beneficiaries. Imported legacy proofs remain available for Wallet review. New Finance payment-proof submission stays removed.

Statements include prepared, awaiting review, closed, disputed, resolved and voided examples. Disputes include all five lifecycle statuses, attachments and discussions. Chat includes read/unread positions and downloadable attachments. Invitations include pending, accepted, expired and revoked examples. Notification history includes unread, read and archived entries.

Email Center contains **2,000 synthetic history records**. SMTP is disabled for this demo; no fictional messages are delivered externally. Some temporary workflow states naturally advance as the operational worker runs.

## Performance fix found during seeding

A 25-booking page was returning each partner's full ledger repeatedly. The read now returns company names and bounded settlement summaries, excludes raw ledger histories, respects Finance visibility, and evaluates currencies separately. No financial records were changed by this fix.

| Local measurement | Before | After |
|---|---:|---:|
| Booking-page JSON | 8,008,859 bytes | 59,319 bytes |
| Mean of four booking reads | 890 ms | 46 ms |
| Ten simultaneous booking reads | Four conflicts | Ten HTTP 200 responses |
| Concurrent batch duration | 7,743 ms | 246 ms |

These are measurements from the optimized local preview, not a full production load test.

## Verification

- Original credential records unchanged.
- **267 foreign-key checks**, no orphan references.
- No booking lifecycle or readiness integrity findings.
- Wallet journals and monthly source/repayment allocations reconcile.
- Zero ledger-projection and frozen-statement mismatches.
- **455 stored files** verified on disk; no missing files or size mismatches.
- **59 browser page visits** across all four accounts; no server errors.
- All **21 licensed tour image files** and **12 PDF downloads** verified through the running app.
- **54 example case-detail reads** and **8 fully opened booking manifests** passed, including accepted price changes, partial cancellation, legacy no-show, restoration and collection confirmation.
- New Partner login verified through the real sign-in screen.
- Booking-list integration regression covers large ledger payloads, separate currencies and assigned-only staff without Finance access.
- API type checking, lint and optimized web build passed. Disposable test schemas were removed after testing.

## Running and reviewing

The optimized local preview is running at **http://localhost:3000**. A normal browser refresh loads the new data; the preserved accounts can use their existing passwords. If the preview has been stopped, run `node scripts/start-massive-demo.mjs` from D:\project after freeing ports 3000/4000. For code development, stop that preview first and use the usual `pnpm dev`.

Implementation scripts are `scripts/prepare-massive-demo.mjs`, `scripts/run-massive-demo.mjs`, the `apps/api/src/scripts/massive-project-*` modules, and `scripts/verify-massive-demo-browser.mjs`. Preparation creates a fresh schema; activation is allowed only after successful verification and credential checks. The CLI refuses remote/production targets. Read-only verification is available with `node scripts/run-massive-demo.mjs --phase=verify`. Evidence and the new account password are under `D:\project\.local\massive-demo`; screenshots are under `D:\project\test-results\massive-demo`.

## Example booking links

Open these while signed in as the admin. A draft without an official reference can be found using its Partner reference in that Partner's workspace.

| Partner | Scenario | Booking reference |
|---|---|---|
| Finance Lab Partner | DRAFT | [UPCOMING-1-519](http://localhost:3000/bookings?bookingId=eab7d462-94a9-44c9-89c2-7b2ebb6877d2) |
| Finance Lab Partner | SUBMITTED | [UP-1-00603](http://localhost:3000/bookings?bookingId=fd4ac74b-5bd9-447c-ad03-0c211c05a0c9) |
| Finance Lab Partner | UNDER_REVIEW | [UP-1-00974](http://localhost:3000/bookings?bookingId=f9a2c36b-f454-4637-ad26-a395dd4574cc) |
| Finance Lab Partner | CHANGES_REQUESTED | [UP-1-00505](http://localhost:3000/bookings?bookingId=e04d410e-7c85-4712-9a89-60186b79d871) |
| Finance Lab Partner | RESUBMITTED | [UP-1-00806](http://localhost:3000/bookings?bookingId=f509641d-5df8-4566-b6f7-8e3d7a4805ef) |
| Finance Lab Partner | CONFIRMED | [UP-1-00162](http://localhost:3000/bookings?bookingId=f9a560df-476b-4564-aa72-6dcbfc4d1f06) |
| Finance Lab Partner | REJECTED | [UP-1-00267](http://localhost:3000/bookings?bookingId=edeb10f2-80c9-4fbc-864e-ad490d50e234) |
| Finance Lab Partner | WITHDRAWN | [UP-1-00988](http://localhost:3000/bookings?bookingId=f8a0772f-078e-476f-ab9d-859676458080) |
| Finance Lab Partner | PENDING_PRICE_AMENDMENT | [FP-2026-377](http://localhost:3000/bookings?bookingId=01a1c1c0-b1eb-719e-b177-3514fb56d78d) |
| Finance Lab Partner | APPLIED_PRICE_AMENDMENT | [UP-1-00310](http://localhost:3000/bookings?bookingId=2ad39991-f5ea-4b6a-886d-7e428dd04e82) |
| Finance Lab Partner | PARTIAL_CANCELLATION | [UP-1-00043](http://localhost:3000/bookings?bookingId=d7ff3df9-4786-47de-a51e-36f9fd986ff3) |
| Finance Lab Partner | CANCELLED | [UP-1-00610](http://localhost:3000/bookings?bookingId=3a9f1432-67d0-4a77-ba82-37d5a75b435e) |
| Finance Lab Partner | LEGACY_NO_SHOW | [NS-000002-6](http://localhost:3000/bookings?bookingId=96a82173-93ff-4f4a-be68-30fe89848b28) |
| Finance Lab Partner | REQUIREMENT_WAIVER | [FP-2026-288](http://localhost:3000/bookings?bookingId=01a1c1c0-716d-7486-a804-6c7976d52667) |
| Finance Lab Partner | PICKUP_ASSIGNED | [UP-1-00421](http://localhost:3000/bookings?bookingId=f3587749-6080-48be-b38b-84c9a3600be9) |
| Finance Lab Partner | PICKUP_NOT_ASSIGNED | [UP-1-00162](http://localhost:3000/bookings?bookingId=f9a560df-476b-4564-aa72-6dcbfc4d1f06) |
| Finance Lab Partner | RESTORATION_PENDING | [UP-1-00080](http://localhost:3000/bookings?bookingId=5f21a518-c230-4492-a30e-7774fa2acf66) |
| Finance Lab Partner | COLLECTION_CONFIRMATION_PENDING | [UP-1-00680](http://localhost:3000/bookings?bookingId=6ca79e3d-264f-45f8-b340-75398e8edc7e) |
| Finance Lab Partner | COLLECTION_CONFIRMATION_APPROVED | [UP-1-00611](http://localhost:3000/bookings?bookingId=a98480d4-661e-46b4-bdd0-26e50ffbf843) |
| Oasis Premier — Settled Demo | DRAFT | [UPCOMING-2-169](http://localhost:3000/bookings?bookingId=f8949a94-1110-4c71-85fd-baa971fbc070) |
| Oasis Premier — Settled Demo | SUBMITTED | [UP-2-00183](http://localhost:3000/bookings?bookingId=f48cfa27-686b-456a-9186-e426bb92e559) |
| Oasis Premier — Settled Demo | UNDER_REVIEW | [UP-2-00694](http://localhost:3000/bookings?bookingId=f78c9d3c-889a-4b04-bb3c-1962a2624616) |
| Oasis Premier — Settled Demo | CHANGES_REQUESTED | [UP-2-00715](http://localhost:3000/bookings?bookingId=fc322071-dbbe-4ccf-9fab-3aa3ad182197) |
| Oasis Premier — Settled Demo | RESUBMITTED | [UP-2-00596](http://localhost:3000/bookings?bookingId=fcf00e93-9660-49d8-a5ba-8189bb7c5e62) |
| Oasis Premier — Settled Demo | CONFIRMED | [UP-2-00141](http://localhost:3000/bookings?bookingId=fd2c4d46-3e7b-461a-be9b-3d34cfa9afcd) |
| Oasis Premier — Settled Demo | REJECTED | [UP-2-00057](http://localhost:3000/bookings?bookingId=cd66ec55-2b2e-4ed2-b6c7-c0a4a55ffca3) |
| Oasis Premier — Settled Demo | WITHDRAWN | [UP-2-00078](http://localhost:3000/bookings?bookingId=efab2194-b343-4818-993c-e7a96ce086f4) |
| Oasis Premier — Settled Demo | PENDING_PRICE_AMENDMENT | [FP-2026-577](http://localhost:3000/bookings?bookingId=01a1c1c1-4412-7e6f-b013-c946c99c60d6) |
| Oasis Premier — Settled Demo | APPLIED_PRICE_AMENDMENT | [UP-2-00610](http://localhost:3000/bookings?bookingId=3d4634cb-9954-4e41-9eeb-7c244b77954e) |
| Oasis Premier — Settled Demo | PARTIAL_CANCELLATION | [UP-2-00785](http://localhost:3000/bookings?bookingId=dbcfd092-c698-4e4d-bbde-c4a4c1d03ac8) |
| Oasis Premier — Settled Demo | CANCELLED | [UP-2-00680](http://localhost:3000/bookings?bookingId=ea02e29a-4ad7-4711-8638-df8834a28399) |
| Oasis Premier — Settled Demo | LEGACY_NO_SHOW | [NS-11599b-2](http://localhost:3000/bookings?bookingId=1d0c6bf1-970d-404a-9148-c8beb48ad22c) |
| Oasis Premier — Settled Demo | REQUIREMENT_WAIVER | [FP-2026-536](http://localhost:3000/bookings?bookingId=01a1c1c1-283c-7a8c-b090-3354cc7b3759) |
| Oasis Premier — Settled Demo | PICKUP_ASSIGNED | [UP-2-00022](http://localhost:3000/bookings?bookingId=d80ed610-ae8a-4ecf-b9e4-2e0b3eaa41d6) |
| Oasis Premier — Settled Demo | PICKUP_NOT_ASSIGNED | [UP-2-00141](http://localhost:3000/bookings?bookingId=fd2c4d46-3e7b-461a-be9b-3d34cfa9afcd) |
| Oasis Premier — Settled Demo | RESTORATION_PENDING | [UP-2-00080](http://localhost:3000/bookings?bookingId=dbce65f8-2042-4bc7-96aa-6104d2dd7ce3) |
| Oasis Premier — Settled Demo | COLLECTION_CONFIRMATION_PENDING | [UP-2-00981](http://localhost:3000/bookings?bookingId=c182c60a-351a-4fef-a4d2-9f2f38fa4274) |
| Oasis Premier — Settled Demo | COLLECTION_CONFIRMATION_APPROVED | [UP-2-00911](http://localhost:3000/bookings?bookingId=dc705b3a-6a75-42ad-a4da-fd2d65c35e06) |
| test 1 | DRAFT | [UPCOMING-3-99](http://localhost:3000/bookings?bookingId=d428d52a-c11a-4fe7-8b01-f65d0760f556) |
| test 1 | SUBMITTED | [UP-3-00673](http://localhost:3000/bookings?bookingId=fefdb042-185e-4acd-b3e6-07ad0c49b468) |
| test 1 | UNDER_REVIEW | [UP-3-00414](http://localhost:3000/bookings?bookingId=ffce490c-594e-4ad7-b0dc-1c454ba5b8e7) |
| test 1 | CHANGES_REQUESTED | [UP-3-00715](http://localhost:3000/bookings?bookingId=f1f4082e-8ee1-44ae-a29a-91f3be5f6d07) |
| test 1 | RESUBMITTED | [UP-3-00526](http://localhost:3000/bookings?bookingId=fd332d07-3db7-48dd-b526-c84e0071a691) |
| test 1 | CONFIRMED | [UP-3-00561](http://localhost:3000/bookings?bookingId=fcf20e99-5b06-4bb5-a6fd-11390d545e60) |
| test 1 | REJECTED | [UP-3-00127](http://localhost:3000/bookings?bookingId=d8ca8ca7-cf49-4f7f-97f9-6b5ae1a70f95) |
| test 1 | WITHDRAWN | [UP-3-00358](http://localhost:3000/bookings?bookingId=f77ad59e-c56d-4fb2-b6d3-fb432683cc3c) |
| test 1 | PENDING_PRICE_AMENDMENT | [FP-2026-177](http://localhost:3000/bookings?bookingId=01a1c1c0-1ddb-7605-bf14-cbe4ff94fd1e) |
| test 1 | APPLIED_PRICE_AMENDMENT | [UP-3-00232](http://localhost:3000/bookings?bookingId=ca67afb5-9c5a-4efa-8741-5989f89887a4) |
| test 1 | PARTIAL_CANCELLATION | [UP-3-00904](http://localhost:3000/bookings?bookingId=d67f5bb3-feab-4601-891a-b43ab6ef6e57) |
| test 1 | CANCELLED | [FP-2026-192](http://localhost:3000/bookings?bookingId=01a1c1c0-2b28-7a33-a9c3-71a4e5ae3396) |
| test 1 | LEGACY_NO_SHOW | [NS-e1cae7-5](http://localhost:3000/bookings?bookingId=cd489156-9f2a-443d-992c-f0d0b2032197) |
| test 1 | REQUIREMENT_WAIVER | [FP-2026-184](http://localhost:3000/bookings?bookingId=01a1c1c0-25a6-7283-af08-4493ba8e93f8) |
| test 1 | PICKUP_ASSIGNED | [UP-3-00400](http://localhost:3000/bookings?bookingId=d20d6fa5-be9f-4986-ba83-9563e076dce2) |
| test 1 | PICKUP_NOT_ASSIGNED | [UP-3-00561](http://localhost:3000/bookings?bookingId=fcf20e99-5b06-4bb5-a6fd-11390d545e60) |
| test 1 | RESTORATION_PENDING | [UP-3-00080](http://localhost:3000/bookings?bookingId=6ab0b072-39ee-4491-963d-20819c25f050) |
| test 1 | COLLECTION_CONFIRMATION_PENDING | [UP-3-00681](http://localhost:3000/bookings?bookingId=00f2a035-743a-407f-b57d-9bf6da9c70ae) |
| test 1 | COLLECTION_CONFIRMATION_APPROVED | [UP-3-00981](http://localhost:3000/bookings?bookingId=3bc86b66-a847-422d-b1d2-240889caadcd) |

## State counts

### approvals

| State | Records |
|---|---:|
| DRAFT | 327 |
| SUBMITTED | 354 |
| UNDER_REVIEW | 300 |
| CHANGES_REQUESTED | 327 |
| RESUBMITTED | 327 |
| CONFIRMED | 21,669 |
| REJECTED | 327 |
| WITHDRAWN | 327 |

### readiness

| State | Records |
|---|---:|
| NOT_READY | 6,887 |
| READY_WITH_WAIVER | 8 |
| READY | 15,189 |
| PENDING | 1,874 |

### amendments

| State | Records |
|---|---:|
| INVALIDATED | 9 |
| REJECTED | 27 |
| APPLIED | 30 |
| PENDING | 28 |

### exceptions

| State | Records |
|---|---:|
| NO_SHOW / APPLIED | 18 |
| CANCELLATION / RESTORED | 6 |
| CANCELLATION / APPLIED | 81 |
| CANCELLATION / WAIVED | 6 |
| CANCELLATION / REJECTED | 24 |
| CANCELLATION / PENDING | 24 |

### statements

| State | Records |
|---|---:|
| PREPARED | 54 |
| VOIDED | 3 |
| CLOSED | 45 |
| RESOLVED | 15 |
| AWAITING_PARTNER_REVIEW | 411 |
| DISPUTED | 15 |

### disputes

| State | Records |
|---|---:|
| UNDER_REVIEW | 48 |
| OPEN | 51 |
| REJECTED | 48 |
| RESOLVED | 48 |
| WAITING_FOR_PARTNER | 48 |

### topups

| State | Records |
|---|---:|
| PENDING_REVIEW | 18 |
| REJECTED | 18 |
| WITHDRAWN | 18 |
| APPROVED | 36 |

### payouts

| State | Records |
|---|---:|
| APPROVED | 5 |
| AWAITING_PARTNER_CONFIRMATION | 5 |
| CANCELLED | 5 |
| FAILED | 5 |
| PAID | 10 |
| PENDING_REVIEW | 5 |
| PROCESSING | 5 |
| RECONCILIATION_REQUIRED | 5 |
| REJECTED | 5 |

### collections

| State | Records |
|---|---:|
| CANCELLED | 12 |
| APPROVED | 12 |
| PENDING | 12 |
