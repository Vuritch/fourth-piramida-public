# Operations and recovery runbook

## Release sequence

1. Use the Node/pnpm versions in [the root README](../README.md) and install the frozen lockfile.
2. Back up PostgreSQL and every private/public upload volume (or private S3 objects). Preserve matching `DOCUMENT_ENCRYPTION_KEY`, `DATA_ENCRYPTION_KEY` and `BETTER_AUTH_SECRET` in a separate access-controlled secret backup. The supplied VPS filesystem backup tool and restore procedure are in [storage deployment](storage-deployment.md).
3. Rehearse restoring into an isolated environment. Record data timestamp, checksums, restore time and operator. Backup completion alone does not establish recoverability.
4. Run [the release gate](testing.md) in owned `fp_test_*` schemas, then rehearse migrations on a restored staging copy. Run integrity checks before and after.
5. Inspect target migration status and [known risks](known-issues.md). Apply checked-in forward migrations with `pnpm --filter @fourth-piramida/database db:migrate:deploy`. Do not edit applied migrations or delete immutable history.
6. Deploy API, web and worker from the same verified release. `/health` is liveness; `/ready` checks database availability and rejects traffic while draining.
7. Verify HTTPS headers, trusted proxy settings, cross-origin mutation rejection, Platform MFA, upload validation, private object access and SMTP acceptance in the actual target environment. Settings configuration indicators do not verify external connectivity.

For recovery, restore a consistent database/object backup with matching encryption keys and reconcile events after that backup. [Deployment configuration](../deploy/README.md) describes the prepared topology. MFA enrollment/disable revokes earlier sessions; operators need their authenticator and recovery codes available.

## Worker and monitoring

Run `pnpm --filter @fourth-piramida/api worker` separately in production, with `API_RUN_JOBS=false` on API replicas. Local development runs jobs in the API by default. PostgreSQL advisory locks coordinate jobs; email rows also use recovery leases.

Jobs cover payment reminders, pending finance receipt cleanup, expired authentication rate-limit records, email delivery, read-only financial integrity, durable Booking readiness/retries, operational completion and existing cancellation-finance retries. Missing hotel or room details do not automatically cancel a booking. Missing required documents cause automatic cancellation at the frozen Tour Time Slot only when the booking's frozen document-cancellation policy is enabled. That cancellation takes precedence over completion, including after delayed worker recovery. Otherwise automatic completion occurs at the frozen service end with unresolved requirements preserved as `NOT_READY`, exact missing items and deduplicated notices. Cancelled bookings remain excluded from operational completion. Finance posting stays separate. See [Booking workflows](booking-workflows.md).

Financial posting must resolve pending cancellation/no-show decisions through the existing workflow. Cancellation-finance retry handles existing eligible cases; it is not an instruction to cancel Bookings for missing requirements. A readiness service failure remains retryable and cannot be reported as an empty verified result.

Platform Settings → System exposes job and paginated email status. `SENT` means SMTP accepted the message, not confirmed inbox delivery. The outbox retries with backoff and expires stale authentication/invitation mail. A crash after SMTP acceptance can produce duplicate delivery. Termination stops new work and waits for bounded in-flight work; leases recover after expiry.

Configure external alerts for failed or stale jobs, aged mail, API 5xx, `/ready` failures, storage errors, pool saturation, disk pressure and integrity findings. Repository logging alone does not create alerts. Keep identities, credentials, tokens and message bodies out of logs.

## Read-only integrity and historical review

```sh
pnpm --filter @fourth-piramida/api integrity:check
pnpm --filter @fourth-piramida/api booking:integrity
pnpm --filter @fourth-piramida/api booking:readiness-integrity
pnpm --filter @fourth-piramida/api operations:check
```

These diagnostics report their respective financial, lifecycle, readiness and operations findings; they do not repair historical rows. Investigate frozen evidence before any authorized correction. The ledger remains the financial authority. [Known issues](known-issues.md) preserves unresolved historical findings.

Older confirmed Bookings can lack reliable frozen timing. `apps/api/dist/scripts/backfill-booking-timing.js` previews candidates without arguments. Use `--apply` only for an explicitly reviewed maintenance operation after backup. Ambiguous history requires evidence review; do not invent historical durations from current catalog settings. Completed Bookings and immutable financial snapshots remain protected.

Issued statement arithmetic corrections use Admin → Periodic Statements → Reconcile balance. The service locks and revalidates the frozen statement, requires a reason, and records an immutable correction without changing original lines or posting a new ledger movement. It cannot repair economic inaccuracies merely by balancing arithmetic. Never disable immutability triggers to rewrite application history.

## Booking operations

Current Bookings use manually entered hotel pickup details; the hotel directory is retired. Confirmation freezes requirements and commercial/service values. Missing requirements produce readiness warnings while otherwise eligible operational completion proceeds at service end.

Pickup is arranged from the Bookings row, below **View booking**. Staff need `pickups.edit`; only active confirmed bookings before their frozen departure can be edited, including bookings awaiting amendment review. Pending cancellations lock pickup editing. The popup edits pickup time and public guest instructions; Gate and Reception replace the instructions with the English preset, which can be edited before saving. Missing hotel, room and required documents are nonblocking warnings and remain outstanding after saving. Internal operations notes are preserved when omitted. Version conflicts require an explicit reload before another save. A valid saved pickup time, including legacy assignments without a timestamp, displays **Pickup arranged** for admins and partners. The former `/pickups` route redirects to Bookings and accepts legacy booking IDs and valid date filters. Pickup history, manifest export, notifications and permission keys remain available to existing integrations.

Allowed document operations remain available before departure, including during pending amendment review. Pending cancellation locks Booking mutations for both roles while allowing withdrawal of a pending non-automatic cancellation. Full cancellation is permanently read-only; partial cancellation preserves the remaining active Booking. Backend locks and versions enforce these rules during concurrent actions.

Language scheduling is Product/date/day/departure availability, without individual human Guide profiles or rosters. Synthetic compatibility records must preserve existing booked coverage. Tour capacity and Partner access remain independent validations.

## FX and finance

`FX_PROVIDER=EXCHANGE_RATE_API` uses `FX_PROVIDER_URL`; `FX_PROVIDER=DISABLED` requires Admin overrides for new cross-currency collections. The worker checks hourly and follows provider timestamps for daily refresh. Admin can refresh rates in Settings → Finance & Rates.

Rates are immutable observations. A validated cache is restricted to its provider/source; `FX_MAX_AGE_HOURS` defaults to, and cannot exceed, 24 hours. Stale/missing rates block conversion pending refresh or Admin intervention. Admin overrides need a reason and expire after 24 hours.

Actual cross-currency collection freezes its observation and exact conversion. Later rates never change historical collections or finance entries. Collector/currency changes are blocked after actual collection. Expected FP Collection is a request, not received cash. Refer to [settlement](booking-settlement.md) and [payment terms](payment-terms.md).

## Identity, storage and email recovery

Historical passenger identities remain masked in normal responses. Scoped reveal needs a current password, reason, rate-limit allowance and immutable audit event. The current simplified flow does not collect individual identity fields. There is no automatic identity/passport deletion.

`pnpm --filter @fourth-piramida/api privacy:encrypt` inventories legacy plaintext without changing it. Add `--apply` only after backup and reviewed maintenance authorization. It uses batches and optimistic versions. Production needs a separate 32-byte base64 encryption key; changing a key/auth secret without a compatible migration can make protected data unreadable. Preserve keys with backups. No automatic key rotation is enabled.

Use one-time recovery codes for a lost authenticator. If all recovery methods are lost, use an operator-controlled identity verification/account recovery procedure with audit and session revocation. There is no public MFA bypass.

Keep private filesystem storage encrypted, access-controlled, persistent and backed up. For S3, configure bucket privacy, encryption, versioning and restricted runtime prefixes. [Document storage](document-storage.md) describes API access and upload validation. For SMTP outages, inspect safe error classes or provider logs, repair connectivity and confirm a staging message. Use a new authorized request to replace expired mail links.

Wallet mail is tracked by the `wallet_mail_intents` worker job. If a Wallet action succeeded and its email is delayed, look up the existing deposit or payout and check both `wallet_mail_intents` and `smtp_outbox` in Operational Jobs. The first job retries staging and the second job retries delivery. Apply the Wallet mail-intent migration before starting the updated API and worker.

## Sample data and archival

Use [the current local dataset guide](latest-project-demo-data.md). Seeds are fictional and require local guarded opt-in. Resetting active business data or switching the active schema is a separate backed-up operation; the seeder does not silently wipe existing rows or replace login credentials.

Archive referenced companies/Products through lifecycle routes. Preserve Bookings, commercial snapshots, ledger entries, issued statements and audit records. Draft/file removal is a separate authorized workflow. Do not copy sample transactions to production.

## Booking workflow rollout and document cleanup

For the live-update and scale fixes, deploy migration `20261026160000_live_scale_reliability` before starting the updated API and worker. Keep `API_RATE_LIMIT_PER_MINUTE` consistent across replicas. User request quotas now share PostgreSQL state; database unavailability returns a retryable 503 rather than bypassing enforcement. Live connections share a six-connection user limit, release on close, and recover crashed-process slots after a 45-second lease expires.

Prepared PDFs use private, shared short-lived database storage. Their three-minute tickets survive API restarts and remain bound to actor, workspace and document. Storage is capped at 64 MiB of PDF content and 1,024 outstanding tickets; a single PDF remains limited to 32 MiB. Expired tickets are pruned on preparation and every minute. API shutdown must not clear valid shared tickets.

Booking uploads persist a recovery intent before storage is written and remove it in the same transaction that registers the document. Unfinished intents expire after one hour; `booking_document_cleanup` removes abandoned files and retains retry state on storage failures. Registered documents are protected from this recovery path. S3 uploads have a one-minute request timeout, and permanent cleanup continues to require listing/deleting object versions. Run the worker alongside API replicas. Historical untracked objects created before this migration need a separate inventory review; this ledger tracks new uploads.

`BOOKING_PUSH_ENABLED=false` disables booking-change push explicitly. When a live connection is unavailable, visible booking lists reconcile every ten seconds through the existing bounded refresh coordinator. Healthy connections retain a one-minute safety refresh; hidden tabs defer reads until foregrounded.

Repeatable local load evidence and the guarded driver are retained under `artifacts/live-scale-fixes-2026-10-26/`. The sustained driver accepts duration and client count, for example `node artifacts/live-scale-fixes-2026-10-26/soak.mjs 900 50` after preparing its owned synthetic schema. It fails on HTTP/scope faults, p95 budgets (list/summary 1,500 ms, exact search 750 ms, detail 2,000 ms, approval queue 2,500 ms), or sampled API RSS above 1,024 MiB. These are local engineering targets for this fixture and host; establish deployment-specific service objectives before production sizing. The report records measured duration, dataset, source snapshot and remaining deployment checks.

Migration 20261023120000_booking_workflow_changes enables document cancellation for existing upcoming tours, queues immediate requirement evaluation, and schedules retention for closed Bookings using their original terminal timestamps. Validate affected records in staging, then deploy API, worker and web together. Startup requires the current schema.

The worker evaluates departure cancellation before completion and runs booking_document_cleanup every minute. Monitor overdue readiness work, deferred automatic-cancellation finance and cleanup failures through operational job state. Storage failures retain retry state; do not mark files purged manually. S3 permissions must include listing and deleting object versions. Restoration cancels unclaimed purges; claimed files remain unavailable. Fee revisions/restoration require versions, unique request IDs and immutable audit evidence; corrections use compensating ledger entries.

Migration `20261025100000_booking_status_restoration` adds immutable status corrections, restoration requests/events and a settlement generation counter. It does not rewrite accepted booking prices or cash receipts. Only the Platform Admin owner may correct closed statuses and decide restoration requests. Pending partner requests expire at the frozen departure; opening or deciding a request also enforces expiry. Expired requests require a separate owner correction. Past restorations target Completed and create a financial-review marker; post the resulting settlement through the existing finance workflow. Generation-specific posting keys prevent duplicate settlement after repeated corrections. The dedicated verification command is `pnpm test:status-restoration`; follow [the manual test guide](manual-booking-status-restoration.md) for rollout checks.
