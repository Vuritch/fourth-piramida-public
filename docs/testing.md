# Testing and release verification

Use the Node/pnpm versions in [the root README](../README.md), install the frozen lockfile, and start local PostgreSQL. Database and browser tests must use an isolated lowercase `fp_test_*` schema, never application data.

## Focused checks

The Audit Center browser suite renders the real workspace with project styles and fictional data. It checks changed fields, authoritative totals, filters, cursors, retry/export behavior, typing, keyboard focus, mobile wrapping, dark mode, RTL and axe accessibility. It does not certify a live signed-in session or physical devices. API audit tests require the disposable database setup and cover rollback, concurrent edits, immutable evidence, role/MFA gates, redaction and export limits. Shared full-suite fixture limitations remain in [known issues](known-issues.md).

```sh
pnpm --filter @fourth-piramida/api test:unit
pnpm test:inputs
pnpm test:settings-localization
pnpm test:audit-page
pnpm test:partner-editing
node scripts/local-test.mjs --integration
pnpm lint
pnpm i18n:check
pnpm typecheck
```

The unit runner injects dependencies and uses an unreachable dummy database. `local-test.mjs` creates an owned schema, applies the forward migrations, builds dependencies and runs database tests. It drops only schemas it created and marked, including failed runs. `--keep-schema` retains fixtures for investigation; `--prepare-only` prepares and retains a schema for subsequent browser testing. Existing or unmarked schemas are not claimed or deleted.

`test:inputs` runs the real input and workspace components in Chromium with isolated API fixtures. It checks current drafts, date and numeric validation, amendment preview ordering, optimistic Pickup saves, failure/retry behavior, Dispute record switching, refreshed row data and permissions, responsive Partner layouts, supported Tour page sizes and Readiness filter submission/recovery. It requires installed Chromium and does not use a database or start application workers.

Select a regression file by its path relative to `apps/api`:

```sh
node scripts/local-test.mjs --integration src/modules/bookings/booking-amendment-lifecycle.integration.test.ts
```

Relevant regression suites include:

- `booking-amendment-lifecycle.integration.test.ts`: review decisions, withdrawal, capacity preservation, concurrent actions and cancellation editing locks.
- `booking-partner-editing.integration.test.ts`: initial request corrections, atomic hold reallocation, authoritative extras and Guide validation, stale Admin versions, immutable amendment replacement/withdrawal, concurrent decisions, rollback and real authenticated HTTP routes.
- `booking-amendment-impact.integration.test.ts`: backend impact preview, frozen service timing, transaction revalidation and rollback.
- `booking-withdrawal-cancellation.integration.test.ts`: request withdrawal, cancellation decisions and competing actions.
- `booking-durable-readiness.integration.test.ts` and `booking-documents-readiness.integration.test.ts`: frozen requirements, document operations and failure recovery.
- `booking-delivery4.integration.test.ts`: scoped activity/search, local service dates, full Readiness scan pagination across batches, stale cursor rejection and read-only results.
- `booking-operational-completion.integration.test.ts`: service-end completion and missing requirements.
- `booking-paid-extra-services.integration.test.ts`: accepted extra-service prices, amendments, consumption and cancellation.
- `booking-pickup-assignment-notifications.integration.test.ts`: public pickup instructions, private-note isolation, recipient scope, concurrent saves, notification rollback and cancellation/departure locks.
- `booking-pickup-notifications.integration.test.ts`: Admin hotel/room change alerts and immutable Booking commitments.
- `translation-package.integration.test.ts`: complete structured exports/imports, publication locks, stale-source/value conflicts, concurrent edits, rollback and Admin-only APIs.
- `partner-company-profile-concurrency.integration.test.ts`: conditional profile updates, one concurrent winner and retry after reviewing current values.
- `booking-notification-categories.integration.test.ts`: independent Booking/Pickup preferences and mandatory operational warning delivery.

`test:settings-localization` bundles real settings/localization components with isolated HTTP fixtures, exercises them in Chromium and checks selected axe rules. It covers retained drafts, navigation guards, failed saves/imports, translation history, provider refresh, two-factor error messages, language preference failure, Partner security/devices, currency labels and native constraint validation. It does not certify a production deployment, every route, or translation quality.

`test:partner-editing` renders the actual amendment editor and EditorDialog in Chromium with fictional stateful API fixtures. It checks pre-confirmation editing, staged amendment fields, required version/preview tokens, retained drafts and conflict recovery, complete-history retry, malformed pricing, explicit amendment withdrawal, close guards, terminal Booking restrictions and settlement-currency labels. The release gate includes this suite. Its HTTP fixtures do not replace the separate real PostgreSQL and authenticated API tests.

`pnpm test:auth-recovery` checks the uncached session/access/MFA reads, bounded transient retries, immediate access-denial handling and a real loopback API interruption lasting more than five seconds. `e2e/booking-pickup-notifications.spec.mjs` verifies Admin saves, live Partner alerts, open Booking updates, unsaved-input preservation and failed-refresh recovery on desktop and mobile.

Browser suites under `e2e/` cover approval failures/retries, amendment previews, extras, readiness and operational activity. `pnpm test:e2e` creates and migrates a fresh locally owned schema, runs Playwright, and drops that schema in a finalizer. Build API/web first. Additional Playwright arguments can select files, projects or cases. Direct `pnpm exec playwright test` runs require a prepared owned `TEST_DATABASE_URL`; that caller owns final schema cleanup. Recovery/stabilization fixtures retain their records until schema teardown, preserving last-owner and immutable-history safeguards. [Playwright configuration](../playwright.config.mjs) defines its verification services. Service ports, schema and fixture accounts must remain separate from the running application. Legacy suites outside the maintained cases remain advisory; the release gate uses the maintained targeted browser fixtures.

Run database generation/build/typecheck serially with browser verification. Avoid concurrent Prisma generation or competing dev servers in the same checkout.

## Full release gate

Set `TEST_DATABASE_URL` to a local PostgreSQL URL with a lowercase schema such as `fp_test_release`. Install the matching Chromium browser, then run:

```sh
pnpm exec playwright install chromium
pnpm release:check
```

On Windows, run `./scripts/with-project-node.ps1 pnpm release:check` to select the local pinned
runtime under `.local/runtime/node-v24.21.0-win-x64/`. The helper verifies `.nvmrc` and restores
PATH after the command. The release gate requires a clean committed snapshot and checks the
actual pnpm version, not just the declared package manager.

`RELEASE_KNOWN_FAILURES=1` allows only the named assertion signatures in
`scripts/integration-isolation.json` (file, test name, assertion code/operator, values and source
location). All other assertions, timeouts, crashed processes, incomplete reports and cancelled
tests fail. Schema creation, migration, process startup and cleanup failures always fail, including
inside a file with a documented assertion exception. `node --test scripts/api-test-policy.test.mjs`
tests these boundaries, including an actual child runner and reporter, and runs in the release gate.

The separate `Legacy browser advisory` workflow can be manually dispatched once registered on the
default branch, and runs when its workflow file changes. It retains traces/reports and stops after
five failures. Only the browser test step is advisory; setup/build/cleanup failures still fail the
job. Its outcome summary is not a production certification. Maintained fixtures and the Wallet
browser journey remain blocking in `Verify` and `Release image verification`.

The release runner checks source packaging and generated proxy routes, prepares migrations, validates the schema, runs typecheck/lint/localization checks, the targeted browser fixtures (including the Wallet browser journey), unit/integration tests, builds, unit coverage, API contract checks and the dependency audit. Order-sensitive API files run in their own migrated schemas. The statement-notification defect was fixed on 28 October; `scripts/integration-isolation.json` now has no known-failure allowances. The runner stops on any failure and cleans up schemas it owns. GitHub Actions verification, release-image, and advisory workflows were removed on 2026-10-23; run these checks locally when needed. [Package A closure](release-evidence-2026-10-21-package-a-closure.md) records the historical frozen source and verification evidence.

Automatically generated test schemas contain a timestamp and random suffix, stay within PostgreSQL's 63-character identifier limit, and commit their ownership marker atomically with creation. Ordinary test runs refuse reuse of an existing schema. `--prepare-only` may reuse an explicitly named owned test schema for release preparation. The concurrency regression test verifies that two competing creators produce exactly one owner. Source ZIP checks are documented in [source packaging](source-packaging.md).

For read-only source checks:

```sh
node scripts/check-source-packaging.mjs
node scripts/generate-proxy-routes.mjs
```

Use `node scripts/generate-proxy-routes.mjs --write` only when deliberately regenerating named adapters from `scripts/proxy-routes.json`.

Record exact commands, environment, counts, failures and skipped cases for each verification run. Keep generated reports in ignored artifact directories or an external review archive. A focused pass does not establish a clean full-suite result. [Known issues](known-issues.md) retains unresolved failures and release limitations; do not skip assertions or rewrite historical data to conceal them.
