# Performance operations

## Connection budget

`DATABASE_POOL_MAX` defaults to 5 request connections per API process (allowed range 1–100). Each API also has two search connections, two reserved reference-search connections and one shared PostgreSQL live-event listener. With production `API_RUN_JOBS=false`, plan:

`API connection ceiling ≈ replicas × (request pool + 2 search + 2 reference search + 1 listener)`

At the default request pool this is approximately 10 per API; four replicas with request pools of 10 can approach 60, before auxiliary clients. Search pools/listeners are lazy but still belong in the ceiling. These are connection limits, not measured capacity recommendations.

The separate worker has its own default pool of 5 and up to 13 concurrent job sessions in the current job registry. Each running job pins one physical connection for **both** its advisory lock and queries; do not count a second query pool per job. Its conservative ceiling is therefore about 18, not three extra sessions. Disabling jobs or changing the registry changes this count. If jobs run inside each API, add their job-session allowance to those APIs instead.

Reserve connections for migrations, bootstrap/health/support tools, monitoring and PostgreSQL reserved slots. Confirm the actual server `max_connections` and memory before increasing replicas or pool sizes. Background batch limits protect the database but do not establish a supported number of simultaneous users.

`http_request` logs include request ID, route pattern, status, duration, `dbOperations`, `dbOperationMs`, and `dbSlowOperations`. These count Prisma operations, including raw queries; one nested Prisma operation can execute several SQL statements. Operation durations include queueing and can overlap. Do not interpret their sum as PostgreSQL CPU time or an exact SQL count. Job logs include job name, completion/skip/failure, duration, and counts. `capacity_lock_wait` records product-lock acquisition at 50 ms or more.

If a job-lock connection is lost, the run reports failure; PostgreSQL releases the session lock. Idempotency keys and cleanup checkpoints remain required because another replica can then acquire the lock.

## Reproduce local checks

Configure `TEST_DATABASE_URL` with a **separate `fp_test_...` schema**. Benchmark fixtures are retained there. The benchmark and incremental-check scripts refuse the application schema. Set `DATABASE_URL` to the same isolated URL before migrating or running database-backed tests; never point the test suite at application data.

```powershell
$env:DATABASE_URL = $env:TEST_DATABASE_URL
pnpm --filter @fourth-piramida/database db:migrate:deploy
pnpm test
pnpm --filter @fourth-piramida/api exec tsx src/scripts/performance-check.ts --products 1000 --bookings 10000 --ledger 100000 --concurrency 50 --rounds 100
```

The script prints an artifact path and records fixture partner ID, schema, volumes, pool budget, HTTP errors, latency distributions, Prisma operation counts, and query plans. Use a fresh schema for each graduated volume. Supported maxima are 10,000 products, 100,000 bookings, and 1,000,000 ledger entries.

To reuse a fixture, pass its partner UUID to `--reuse-partner`. Set `$fixturePartnerId` to the UUID recorded in the artifact. To check incremental dues and full replay agreement, run:

```powershell
pnpm --filter @fourth-piramida/api exec tsx src/scripts/performance-due-check.ts --partner $fixturePartnerId
```

This adds five synthetic immutable movements in the isolated fixture. It verifies allocation replay and independent ledger sums; it does not modify application data. Reused benchmark runs begin with an existing dues projection; their `coldMs` field is the initial call, **not a cold rebuild**. Read `initialState` before comparing.

Local load tests do not certify production throughput. Validate concurrency and connection budgets with a suitable load generator and target deployment network before claiming supported traffic levels.

## Report projection reconciliation

Daily report totals update in the same transaction as each immutable posting, including backdated movements and correcting/reversal entries. UTC posting day, movement type, partner, and currency are separate keys. The migration backfill takes a write-blocking ledger lock to prevent missing or duplicating concurrent postings; schedule this migration appropriately for a busy deployment.

Run this **read-only** command against the desired database:

```powershell
pnpm --filter @fourth-piramida/api exec tsx src/scripts/reconcile-ledger-totals.ts
```

It compares every grouped daily amount and movement count with the ledger and exits unsuccessfully if any discrepancy exists. The ledger remains the financial authority. Investigate a discrepancy before rebuilding any projection; never edit the original posted entitlement or movement to make totals match.

For a diagnosed **local non-production** projection inconsistency, first retain a backup of `ledger_daily_totals` and compare the authoritative records. The explicit repair mode is:

```powershell
pnpm --filter @fourth-piramida/api exec tsx src/scripts/reconcile-ledger-totals.ts --apply --reason "Repair investigated stale summaries after local fixture replacement."
```

This mode acquires the integrity-job lock, blocks ledger writes briefly, and updates only derived summary amounts/counts or removes summaries with no source movements. It verifies the rebuild before committing and records an administrative audit event. Original ledger movements, financial postings, wallets and statement history are retained. The monitor's current failure streak is reset only after both the projection and statement integrity checks pass. The default invocation remains read-only; repair mode refuses production or remote databases.

The showcase seed uses the existing sample-data guard (`ALLOW_LOCAL_SAMPLE_SEED=true`, an isolated local `fp_demo_*`/`fp_test_*` schema, and a non-production environment). Its special fixture writes run on one transaction connection with transaction-local settings, and summaries are rebuilt before each fixture transaction commits. Do not use that destructive seed as a repair command for an existing workspace.

Dues store only open allocations/credits plus a ledger checkpoint. New normal postings use the pending-entry queue. Term/statement changes or late entries before that checkpoint trigger a bounded-batch rebuild. A UTC day change recalculates aging from the saved projection. All balances remain currency-specific.

## Release checks

```powershell
pnpm typecheck
pnpm lint
pnpm i18n:check
pnpm build
```

Deploy with the checked-in forward migration history. Check the actual schema diff and populated-schema migration behavior for each target before applying changes. Generated benchmarks under `docs/performance-results/` are ignored by Git. See [known issues](known-issues.md) for unresolved release risks.

## Page, refresh and disk budgets (November 2026)

- Booking list responses contain only authorized page data; company settlement uses daily totals grouped by currency. Collection totals are aggregated for page booking IDs. Finance and collection permissions are checked separately.
- Chat previews use one indexed latest-message lookup per conversation. Minimized chat reads only its unread total. Presence/read hints update status rather than downloading messages; reconnect/focus and a 60-second fallback reconcile state. Visible-tab presence still heartbeats every 20 seconds and expires after 60 seconds.
- Navbar Wallet uses counts/summary while closed, details when opened, event-driven updates and a 60-second fallback. Financial mutations are never automatically replayed.
- Public pages send 12 cards by default (maximum 48) and load full tour details on demand. Counts/facets and filtering cover the entire public catalog. A cold public-price index is built in batches of 100 with a 15-second transaction deadline, shared work in progress, an eight-locale cache and a 60-second TTL. This cold build is still proportional to catalog size; it is not a constant-time database projection. It never publishes a partial catalog. Price calculations reuse the detail rules.
- Frozen statement screens request 25 rows by default (maximum 100), with complete SQL summaries. Snapshot JSON is expanded once per query. Legacy statements missing frozen context retain the existing historical resolver, then return only a requested page. Full CSV/PDF exports remain explicitly requested and retain the existing 10,000-line preparation limit.
- Next's public image cache is bounded to 512 MiB. Public thumbnails request appropriate widths; authorized private image previews are generated in memory at at most 960 × 960. Original evidence and PDFs are preserved; no preview copies consume storage quota.
- Browser file transfers share two slots per tab; the API keeps its global two-transfer budget. Other tabs/users can still cause a short wait/busy response. Only the explicit pre-handler `DOCUMENTS_BUSY` upload rejection is automatically retried, at most twice. Other upload failures require a manual retry.
- Cleanup processes at most `STORAGE_CLEANUP_BATCH_SIZE × STORAGE_CLEANUP_MAX_BATCHES` candidates per run (defaults 100 × 10), within a 15-second budget checked between protected operations. One filesystem operation can exceed the remaining budget. Grace periods, reference checks and deletion locks are preserved. Job results report checked/removed counts, pending checks and oldest pending time. Unsafe names are retained and rotated; they are never passed to filesystem deletion.

Run `node scripts/deployment-capacity-check.mjs --deploy-dir deploy` on the VPS for a read-only resource snapshot. The report shows capacity and log settings. Measure free disk from the Docker host. Rehearse uploads, PDFs, backups, restores and mixed authenticated page load on the target VPS.
