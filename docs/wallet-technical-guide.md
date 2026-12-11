# Wallet technical operations

## Runtime and database

Use the versions in package manifests: Node >=24.21.0 <25, pnpm >=12.7.0 <13, PostgreSQL with the project's migrations. The additive wallet migration is `packages/database/prisma/migrations/20261018080000_partner_wallet/migration.sql`. It creates wallet journals, holds, policy/method/destination/route versions, requests, quotes, allocations, recovery cases, booking funding and database guards.

**Do not edit an already applied migration or reset/reseed the business database.** Local inspection during this continuation found the wallet migration and the later currency-request migration already applied. This implementation pass applied migrations only to owned disposable test schemas. No new business migration is needed for the Prisma relation declarations added in this pass: they describe the existing named foreign keys with their existing NoAction semantics.

For a new deployment, obtain the separately authorized migration window, back up the database, install/generate/build dependencies, run the project's migration deploy command, validate readiness and inspect integrity. Use a migration owner distinct from the runtime role. The runtime role must not own financial tables or be able to disable triggers, truncate history or change schema. Do not remove guards to make a failed write succeed.

Required operational configuration:

- `DATA_ENCRYPTION_KEY`: stable protected encryption key for payout destinations. Back up and rotate using an explicit migration procedure; changing it casually makes existing bank details unreadable.
- Production private storage uses the encrypted filesystem or a private S3 bucket. Wallet receipts use Finance receipt storage with file-size and signature validation, claims and unclaimed-file retention. Local verification uses `DOCUMENT_LOCAL_DIR` outside business storage.
- Enabled settlement currencies and valid approved exchange-rate versions. USD is exactly 1; rates are currency units per USD. Finance-to-Wallet and payout previews reject changed/expired rates; accepted historical payment terms remain frozen.
- Existing authentication, company access checks, CSRF, rate limits and Admin MFA policy. Wallet routes expose PLATFORM_ADMIN/PARTNER_ADMIN scopes only. Do not expose private files through a public bucket.
- Existing notification/outbox delivery. In-app Wallet and Wallet-email preferences are respected; outbound mail has canonical FINANCE business metadata. Financial writes enqueue configured notifications atomically. SMTP sending happens outside the transaction.

Start with Optional policy. Publish real receiving details/routes through Admin and verify destinations manually. No online payment integration or bank verification is included.

## API contracts

Authenticated prefixes are `/api/platform/wallet` and `/api/partner/wallet`; Next's existing BFF preserves auth, origin and private receipt headers. Partner callers can access only their account (`self` or their own ID). Cross-company identifiers return inaccessible/not-found results.

| Read | Purpose |
|---|---|
| `GET /accounts/:partnerId` | Consistent Wallet balances, restrictions, effective policy and Finance eligibility. |
| `GET /accounts/:partnerId/configuration` | Receiving methods, masked destinations, routes; Admin-only owner choices. |
| `GET /accounts/:partnerId/booking-context?bookingId=...` | Historical funding policy/source and this booking's own reservation. |
| `GET /accounts/:partnerId/pages/:resource?cursor=...&status=...` | Bounded history, total and scoped cursor. Resources: top-ups, payouts, transactions, reservations, activity, recoveries. |
| `GET /accounts/:partnerId/records/:id` | Scoped notification/deep-link detail, including activity fallback. |
| `GET /accounts/:partnerId/top-ups/:id/review` | Admin rate and duplicate evidence context. |
| `GET /accounts/:partnerId/receipts/:id` | Authorized private evidence download with audited access. |
| `GET /funding/:bookingId` | Scoped booking funding summary. |
| Admin `GET /partners`, `/review-queue`, `/integrity` | Partner lookup, cross-company review queue, read-only diagnostics. |

Partner lookup accepts `search`, `status` and `cursor`, with exact totals and a next cursor. Review queues include exact totals and Partner-confirmation requests. History pages accept `search` and `limit` as well as cursor/status; filtering and pagination happen on the server, including booking references. Configuration includes enabled currencies in global scope. Admin `GET /accounts/:partnerId/finance-entries?kind=credit|debt|recoverable&search=...&cursor=...` supports the identified Finance-entry selectors.

Admin `admin-adjustment` accepts USD credit/debit with a request identity, evidence confirmation, reference, reason and optional private receipt. Credit checks both deposit requests and direct credits for normalized reference/receipt matches. Direct matches are blocked; a genuinely separate payment with matching evidence uses the reviewed deposit workflow. Ordinary account-funded booking obligations remain in Finance and never automatically alter the Wallet cash journal.

Admin `payment-reminder` requires `finance.record`, a request identity and reason. It rereads the current negative Wallet balance under the financial lock, writes actual in-app notifications/email outbox records respecting preferences, and records queued counts in an audit event. Retry returns the original counts. Settled balances and absent eligible recipients produce explicit errors. Queued email is not confirmation of SMTP delivery.

Protected destination reveal rejects missing, damaged, plaintext or incomplete encrypted data. It never substitutes an account number. Historical data requiring repair must be investigated or replaced with a newly verified destination.

The local repair CLI is `pnpm --filter @fourth-piramida/api exec tsx src/scripts/repair-wallet-records.ts`. Its default is read-only. `--apply --reason "..."` is restricted to local non-production databases and tightly validated legacy record defects: an approved top-up's Partner-ID source link with exactly matching credit, and unsupported booking-funding projection values with no journal, ledger, posted finances or live hold. The exact deterministic plaintext showcase destination is migrated to a new encrypted, pending revision without notifying external recipients or redirecting old requests. Repairs retain immutable history, create audit evidence and backups, and send unsupported funding for Finance evidence review. They do not create cash or a compensating payment without evidence. A valid append-only link correction is recognized by integrity diagnostics; genuine ownership/amount defects remain findings.

Uploads use `POST /accounts/:partnerId/receipts/WALLET_TOP_UP` or Admin `WALLET_PAYOUT`, raw PDF/JPEG/PNG, `content-type`, URL-encoded `x-file-name`, maximum 5 MB. Metadata and proof ownership are rechecked when claimed; a receipt cannot fund two requests.

Mutations use `POST /accounts/:partnerId/actions/:action` with strict validated JSON. Configuration: `policy`, `method`, `route`, `suspend`. Funding: `top-up`, `top-up-preview`, `top-up-decision`, `transfer-preview`, `transfer`. Destinations: `destination`, `destination-review`, `destination-archive`, `destination-reveal`. Payouts: `payout-preview`, `payout`, `payout-transition`, `payout-revision-preview`, `payout-revise`, `payout-paid`, `payout-return`. Finance review/recovery: `credit-verification`, `offset`, `credit-recovery`, `top-up-recovery`, `recovery-apply`.

Financial writes carry a UUID request identity. Retries with the same identity and normalized payload return the original result; changing the payload conflicts. Mutable request decisions also require the reviewed version. Top-up approval requires an Admin-owned server preview. Transfer/payout previews are scoped server records with five-minute expiry. No client checksum authorizes a payment.

## State and transaction rules

Top-ups: Pending review → Approved, Rejected or Withdrawn. Approval has an immutable operation and frozen gross/fee/net/FX/credit calculation. A later reversal creates recovery evidence; it does not rewrite the approved row.

Withdrawals: Pending review → Approved → Processing → Paid. Pending/Approved can be cancelled under allowed rules. Admin may propose terms → Awaiting Partner confirmation → accepted fresh preview → Pending review. Processing can become Reconciliation required, verified Failed, or Paid. Reconciliation required retains funds and the same attempt. One attempt and owner exist per payout; handover changes ownership with audit evidence. Paid records and bank returns are separate immutable operations.

Acquire the shared Partner financial lock before booking/account locks. Global policy and bulk departure changes use the shared global gate. Financial mutations use serializable transactions with bounded whole-transaction retries. Source allocations and database constraints cover concurrent booking, transfer, payout, correction and approval paths.

## Journal and existing Finance bridge

All money is exact integer cents in calculations, decimal strings at API boundaries, with rates scaled to eight decimals. Financial operations have at least two non-zero postings and balance independently per currency. Zero-net account lines are combined. Available Wallet money cannot go below active reservations.

| Event | Journal effect |
|---|---|
| Verified top-up | Offline clearing → fees/FX clearing → Wallet. Only net verified USD credits Wallet. |
| Reservation | Append reservation events; no cash debit yet. |
| Booking confirmation/increase | Wallet → booking funding; capture hold once. |
| Recognized booking settlement | Booking funding → Finance clearing plus existing negative Wallet-settlement ledger bridge. Excess booking funding returns to Wallet. |
| Finance transfer | Allocate eligible source credit; Finance clearing → Wallet, with frozen FX where necessary; positive bridge entries consume that same existing Finance credit. |
| Verified payout | Wallet or allocated Finance → fees and offline/FX clearing; capture hold once. Record actual bank outcome independently of agreed terms. |
| Bank return/shortfall | Separate compensating credit, capped to original Partner entitlement; never recreate a fee or company overpayment. |
| Recovery | Recover unreserved Wallet money, retain reserved funds, record a residual receivable/recovery case once. Explicit subsequent applications reduce that debt. |

At tour completion, Fourth Piramida collection mode records the full expected collection when there is no prior collection history. The immutable record is marked `AUTO_COMPLETION`; any manual history prevents an automatic top-up. The worker posts clean completed bookings in a separate, retryable financial transaction. Financial reviews and unavailable FX can defer posting. Excess above the confirmed entitlement goes to Wallet at the frozen booking rate; unrelated commercial debts retain their existing explicit offset workflow.

Authorized platform users with both `collections.record` and `collections.reverse` can correct a posted completed payment through `POST /api/platform/bookings/submitted/:bookingId/collections/:collectionId/correct`. The command requires a client request ID, a nonnegative actual amount and an audit reason. It appends a reversal and replacement (zero creates only a reversal), preserves original FX and history, and reconciles the ledger, Wallet and related recoveries atomically. Idempotent replays return the original result. Spent or reserved money is handled through recovery debt; reserved payout funds remain protected. Restored correction credits repay related recovery debt without sweeping future top-ups. Legacy earnings already offset against another debt require explicit allocation review.

## Read-only integrity

Admin can call `GET /api/platform/wallet/integrity` or run `pnpm --filter @fourth-piramida/api wallet:integrity`. The service starts a read-only RepeatableRead transaction, returns `clean`, bounded findings and a truncation flag, and performs no repair.

Checks include journal imbalance, over-reservation, booking funding/settlement projection drift, overallocated Finance sources, orphan holds, missing/mis-scoped claimed proofs and mismatched top-up/payout operation links. Exit code 2 from the CLI means findings need investigation. Review evidence and make approved compensating entries; do not update immutable journal rows.

## Reproduce verification safely

`pnpm test:wallet` creates its own local `fp_test_wallet_*` schema, deploys migrations there, runs Wallet plus relevant booking regressions and drops the owned schema in `finally`. `pnpm test:wallet:browser` additionally builds isolated `.next-wallet-verification` output and runs real authenticated API/web journeys on ports 4107/3107. It does not reuse the normal developer server.

`node scripts/test-wallet.mjs --all` runs the full integration suite in a fresh owned schema. Set `WALLET_TEST_EVIDENCE` for logs/screenshots/traces outside the repository; default output is ignored `test-results/wallet`. The runner never prints a database URL and never migrates the application's schema. `--reuse-build` is a development aid only when application source has not changed since the preceding build; final browser evidence must use a fresh build.

Run lint, forced typecheck/build, localization, unit and existing interface suites as well. Some older integration callers have independent baseline failures; the evidence report distinguishes those from Wallet regressions. Do not infer production readiness merely from static localization extraction or passing unit tests.
