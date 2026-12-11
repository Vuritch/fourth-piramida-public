# Live bookings: source review and implementation handoff

Status: implementation exists locally and was reviewed/repaired on 21 October 2026; full acceptance is incomplete. See the [implementation review and remaining work](live-bookings-review.md). The original design review used commit `10cee2fbbad43f5817d2432c6691c0af76c64e2a`, branch `Omar`; the findings below describe that starting baseline.

This work is an interlude before the remaining audit packages B–L. It does not reopen Package A or replace the [full audit plan](audit-verification-and-fix-plan-2026-10-20.md).

## 1. Recommendation in simple language

Yes: make the Admin and Partner Bookings pages reliably update themselves. An operator should see a committed status change without pressing Refresh. Reuse the live connection already used by notifications.

The server should send a small message meaning “your bookings may have changed.” The browser then asks the normal, protected API for the current page. This keeps permission checks, filters, totals, and status calculations in one place.

This has a small real cost. It should be unobtrusive at the intended workload if requests are grouped, limited, and measured. Nobody can honestly guarantee zero performance impact or zero lag on every device and connection. The acceptance checks below make the performance promise testable.

Do this as a focused reliability and usability change. Do not build a new real-time platform, replace the table, or start the other packages at the same time.

## 2. What the source actually does today

Both `/bookings` and `/partner/bookings` render `BookingDraftWorkspace` and the shared `BookingTable`. The workspace shell mounts `LiveNotifications` once per shell instance.

The usual confirmation path is already wired:

```mermaid
flowchart LR
  A[Admin confirms booking] --> B[Transaction saves booking and eligible Partner notification]
  B --> C[Notification feed revision changes]
  C --> D[Existing PostgreSQL listener and SSE stream]
  D --> E[Browser notifications:changed event]
  E --> F[BookingTable refetches current page and summary]
```

That path depends on an eligible recipient actually receiving a notification. Source inspection confirms the wiring; this review did not measure its latency or run a new two-account demonstration. The pasted claims of “80% complete,” “0.5–1 second,” and “safe at your scale” are not measured results.

### Findings and what fixing them changes

| Finding | Assessment from current source | Result after this work |
| --- | --- | --- |
| Partner live updates depend on personal booking alerts | Real gap. `notifyBookingEvent` filters Partner recipients with the BOOKING category disabled. Without another feed event, the notification-driven refresh can be absent. | Alerts can stay off while authorized booking data still updates. |
| Manual review-start step | Removed by product decision. Admins decide initial bookings and amendments directly. | Partner updates follow actual decisions; historical review events remain readable. |
| Normal automatic completion can be silent | Real gap. Completion notifications are conditional on missing requirements or evaluation recovery. | Completed status and summary update for authorized viewers. |
| Automatic cancellation posting can be silent | Real gap. Updating `financialPostedAt` need not produce a personal notification. | Admin finance indicators refresh from their authorized API. |
| Every notification can trigger a table refresh | Real inefficiency. Read/archive changes and unrelated categories share `notifications:changed`. Some of those events are still needed for unread-message badges. | All refresh causes share a bounded scheduler; removing unrelated causes requires a separate proven event contract. |
| Existing refresh protection prevents overlapping work | Incorrect. A sequence number rejects stale results, but list/summary requests are neither cancelled nor serialized. Several callers invoke `loadData(true)` directly. | One active refresh cycle and one pending follow-up, with cancellation on query changes. |
| Hidden tabs produce no traffic | Incorrect. The table timer checks visibility, but the shared EventSource remains connected and the server sends heartbeats every 15 seconds. The direct `bookings:refresh` handler also lacks the same visibility guard. | No new automatic booking-data fetches while hidden; shared notification traffic can continue. |
| Stable React row keys guarantee only the changed badge rerenders | Incorrect. Keys preserve identity; memoization also depends on stable props. There are already stable-record and memoized-row helpers, but some modal keys include changing statuses. | Preserve appropriate component state and verify interaction performance, without relying on keys as a guarantee. |
| Adding one trigger on `bookings` covers the whole page | Incomplete. Related tables contribute exception, finance, commercial, readiness, assignment and detail data. | An explicit coverage inventory prevents silent changes from being missed. |
| Broadcasting to every staff member in a company is safe | Incomplete. Staff require `bookings.view`; some can see only assigned bookings. | Signals respect company, permissions, active access and assignment scope. |
| A page of at most 100 rows makes the entire refresh cheap | Unproven. Summary queries cover a wider scope; the current unread lookup can load unread message notifications beyond the visible page. | Measure actual query cost and bound demonstrated expensive work. |
| PostgreSQL automatically merges all rapid updates | Incorrect. Identical notifications can merge within one transaction; separate transactions remain separate. | Explicit server/client coalescing handles bursts. |

### Source map for the implementer

Paths below are repository-relative. Re-read the current files before editing; line numbers and HEAD can change.

| File | Why it matters |
| --- | --- |
| `apps/web/components/workspace-shell.tsx` | Mounts the existing live connection. |
| `apps/web/components/live-notifications.tsx` | EventSource, notification cursor, reconnect and browser dispatch. |
| `apps/web/app/api/notifications/stream/route.ts` | Streaming proxy; preserve its streaming behavior. |
| `apps/web/components/booking-draft-workspace.tsx` | Shared table, draft dialog and save/submit refresh keys. |
| `apps/web/components/booking-table.tsx` | Page/summary loading, events, pagination, actions, modal state and status-dependent child keys. |
| `apps/web/components/booking-manifest-panel.tsx` | Detail loading currently clears snapshots and resets hotel/room inputs; reviewed version is derived from the loaded detail. |
| `apps/web/components/booking-pickup-summary.tsx` | Existing live pickup listener; avoid duplicate detail requests. |
| `apps/web/components/booking-correction-panel.tsx` | Unsaved corrections and stale-version handling. |
| `apps/web/components/booking-dialog.tsx` | Draft editing and dirty state; do not overwrite unsaved work. |
| `apps/web/components/business-message-panel.tsx` | Existing message/read notification behavior. |
| `apps/web/components/ui/pagination.tsx` | Cursor state and existing reset operation. |
| `apps/web/lib/use-stable-records.ts`, `apps/web/components/ui/memoized-list-item.tsx` | Existing record reconciliation and row memoization. |
| `apps/api/src/modules/notifications/notification-stream.ts` | Shared PostgreSQL client, SSE authorization, cursor, heartbeat, backpressure and shutdown. |
| `apps/api/src/modules/bookings/booking-notifications.ts` | Booking alerts and preference filtering. |
| `apps/api/src/modules/bookings/booking-lifecycle.service.ts` | List, summary, review/confirm transitions, cursor conflicts and unread lookup. |
| `apps/api/src/modules/bookings/booking-operational-completion.service.ts` | Automatic completion. |
| `apps/api/src/modules/bookings/booking-exception-workflow.service.ts` | Exception workflow and finance posting. |
| `apps/api/src/modules/access/access.service.ts`, `apps/api/src/modules/access/notification-access.ts` | Active access, permissions, company and assigned-booking rules. |
| `apps/api/src/access-context.ts` | Request-scoped implicit query filtering; do not assume it exists in detached live callbacks. |
| `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/` | Source tables and forward-only migration history. |
| `apps/api/src/modules/notifications/notification-stream.integration.test.ts` | Existing real HTTP/database stream tests. |
| `e2e/booking-pickup-notifications.spec.mjs` | Existing two-account live pickup tests at desktop/mobile widths. |
| `scripts/test-operational-inputs.mjs`, `scripts/test-partner-editing.mjs` | Existing input and editing regression coverage. |

## 3. Product scope: what should be live

1. The visible booking page: approval, completion, exception, readiness, pickup, permitted finance indicators, unread-message badges, row membership and displayed totals.
2. Newly created, submitted, resubmitted, changed or removed bookings appearing/leaving according to the current filters and ordering.
3. An already-open, authorized, read-only booking detail, including deep-linked details outside the current page.
4. Recovery after reconnecting, returning to the tab, or missing an event.
5. The user's own successful actions, using the same refresh coordinator as remote actions.

Unsaved inputs remain the user's work. A live refresh must not silently rewrite an open draft, correction, decision reason, collection entry, message draft, hotel/room edit or pickup edit. This is not collaborative text editing, automatic saving, live PDF regeneration, a finance-rule change or an overhaul of the separate Approvals/Pickup Desk pages. Preserve existing behavior on those pages when shared components change.

“Live” means prompt eventual synchronization after the transaction commits. It does not promise immediate delivery while the network is disconnected or a tab is hidden. Writes still use the existing API and version checks.

## 4. Architecture and event contract

### 4.1 Reuse the existing transport

Keep one EventSource per mounted authenticated workspace shell. Do not add an EventSource per table, row or modal. Keep one dedicated PostgreSQL listener connection per API process and register both notification and booking channels on it.

Recommended flow:

```mermaid
flowchart TD
  A[Booking or covered related change commits] --> B[PostgreSQL booking invalidation]
  B --> C[Existing API listener]
  C --> D[Authorize and route to eligible connected users]
  D --> E[Existing SSE: bookings-changed]
  E --> F[One browser refresh coordinator]
  F --> G[Current protected list and summary APIs]
  F --> H[Active protected read-only detail if open]
  G --> I[Reconcile existing UI state]
  H --> I
```

### 4.2 Database-to-server contract

Use a distinct channel, for example `fourth_piramida_bookings`, separate from `fourth_piramida_notifications`.

Normal internal routing hint:

```json
{"schema":"public","partnerCompanyId":"...","bookingId":"..."}
```

Assignment membership changes also need a targeted internal hint containing the affected `userId`. This is needed for removed assignees: checking only the assignment after deletion would exclude exactly the person whose screen must remove the booking. Define and validate a small discriminated payload contract for ordinary changes versus assignment membership changes.

Internal IDs are routing metadata. They must not contain guest names, notes, phone numbers, room numbers, amounts, document paths or booking content. The API must validate schema, payload shape and routing relationships. A channel name is not authorization. PostgreSQL notifications are visible to database users, so keep internal payloads minimal. [PostgreSQL NOTIFY documentation](https://www.postgresql.org/docs/18/sql-notify.html)

Do not add notification rows, emails, visible alerts or a durable global revision counter just to make the table update.

### 4.3 Server-to-browser contract

Send this named event over the existing authenticated stream:

```text
event: bookings-changed
data: {}

```

Use the empty payload as an invalidation signal. Do not put booking status or booking content into it. The browser must fetch authoritative data from the normal API.

Do not add an `id:` line to booking events. The existing notification `id`/cursor and Last-Event-ID contract belong to the notification feed. Booking events must not overwrite or reinterpret them. SSE supports named events and separate event IDs; it also uses keepalive messages and reconnection behavior. [MDN SSE guide](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)

In `LiveNotifications`, dispatch `bookings:refresh` with a small local detail such as `{ remote: true, reason: "stream" }`. Preserve compatibility with existing local callers that dispatch the same browser event without detail. All variants must enter the same scheduler; remote events must not use the current unconditional immediate path.

### 4.4 Authorization and routing

For each candidate connected user, verify active session/access, current workspace/company, `bookings.view`, and booking scope using explicit server-side checks. Detached PostgreSQL callbacks must not depend on an HTTP request's AsyncLocalStorage filters.

- Platform owners: allowed platform booking scope.
- Platform staff: required permission; if ASSIGNED, only booking-related signals for their permitted assignments.
- Partner owners/staff: matching active company and required permission; honor ASSIGNED scope for staff.
- Removed assignees: a targeted generic refresh is allowed if their current account still has booking-page access; the next authorized API response removes the inaccessible row. Do not send the removed booking's identity/content to the browser.
- Changed roles, archived roles, suspended/expired users, changed companies, deleted sessions and revoked access must stop delivery that is no longer allowed. Preserve the existing session-revocation behavior. A booking permission change must not unnecessarily break a still-authorized notification feed.

Reuse existing access helpers where suitable, without the notification-preference filter. Any short-lived authorization optimization must be invalidated on access/assignment changes; do not introduce an unbounded stale permission cache.

Batch authorization/assignment lookups for connected candidates and changed booking IDs where possible. Avoid one independent permission query for every row and every tab. Keep pending work bounded; define an overflow recovery path that closes affected streams for reconnect/resnapshot rather than growing a queue or broadcasting unfiltered events. Keep the existing stream cap, backpressure handling and cleanup.

### 4.5 Recovery is mandatory

The booking signal is transient. Restore state with a fresh authorized snapshot on initial connection, browser stream reconnection, PostgreSQL listener reconnection and tab foregrounding. Keep the existing 60-second visible-tab fallback and manual retry.

Register LISTEN before triggering the initial resynchronization, and test the initial-connect race. A PostgreSQL reconnect must produce a booking resync even if the browser's SSE socket stayed open and its personal notification revision did not change. [PostgreSQL LISTEN documentation](https://www.postgresql.org/docs/18/sql-listen.html)

Preserve existing notification heartbeat/access checks, reconnect backoff, shutdown behavior and private streaming headers. Do not describe the shared connection as idle-traffic-free.

## 5. Implementation phases, in order

### Phase 0 — Freeze the starting point and prove the gaps

1. Record HEAD, branch, working-tree changes, pinned Node/pnpm versions and current migration count. Preserve unrelated local changes. Read applicable `AGENTS.md`; before Next.js edits read the relevant installed guides required by `apps/web/AGENTS.md`.
2. Read the [Package A closure](release-evidence-2026-10-21-package-a-closure.md), [known issues](known-issues.md), [booking workflow](booking-workflows.md), [testing guide](testing.md) and [performance operations](performance-operations.md).
3. In an owned `fp_test_*` schema, create Admin and Partner contexts. Demonstrate direct confirmation with BOOKING alerts enabled, then disabled, and normal completion. Record which cases already pass, which fail, network request counts and observed timings.
4. Record a production-build baseline at page sizes 25 and 100: list/summary latency, database operation metrics, query plans for expensive paths, browser refresh commits, and typing/menu/scroll behavior.
5. Create an event-coverage inventory before adding triggers. For every visible list/detail field, identify its source, all writers, whether those writers touch relevant Booking fields in the same transaction, and the required routing.

Deliverable: baseline evidence and a completed coverage table. Do not claim a default-path regression just because the feature is not being rebuilt from scratch.

### Phase 1 — Add transactional invalidation coverage

1. Add a new forward migration after the actual current latest migration. Never edit previously applied migrations or run test resets against application data.
2. Add a schema-aware notify helper and carefully scoped triggers for INSERT, DELETE and material UPDATE. Use `TG_TABLE_SCHEMA`; avoid hardcoded `public` in runtime routing. Preserve normal migration/search-path safety.
3. Compare old/new values with null-safe comparisons. An `updatedAt`-only lock/touch or no-op update must not create a booking refresh storm. Do not use `version` alone as proof that every displayed related value changed or stayed unchanged.
4. Emit inside the transaction so aborted writes produce no committed event. The event must describe the affected old/new scope where relevant. Keep functions short and avoid external calls or heavy reads inside triggers.
5. Cover related-table writers that do not already cause a relevant Booking-row signal. Use the inventory below; only add necessary triggers or equivalent transactional signals. Do not assume a row trigger alone completes the task.
6. Cover assignment creation and removal, including cascade/removal cases, with targeted affected-user invalidation. If a row or company changes scope, both old viewers needing removal and new viewers needing addition must recover.
7. Exercise both fresh-schema migrations and upgrade from a populated pre-change test schema. Verify trigger schema isolation and that normal writes still work with no API listener connected.

PostgreSQL delivers transaction notifications after commit and folds identical channel/payload pairs only within the same transaction. A per-booking routing ID means a bulk transaction can still produce many distinct hints; application coalescing remains required. [PostgreSQL NOTIFY transaction rules](https://www.postgresql.org/docs/18/sql-notify.html)

Minimum inventory to complete:

| Displayed behavior | Sources/writers to check | Required outcome |
| --- | --- | --- |
| Draft/create/delete, submit/resubmit, review, confirm, changes requested, rejection/cancellation | Booking lifecycle and draft writers; BookingLifecycleEvent for displayed reason/sections | Correct status, reason, filter membership and totals. |
| Completion and readiness/freshness | Booking completion worker, BookingReadinessWork and readiness evaluation | Update actual completion/readiness changes; fallback handles time-derived changes without a database write. |
| Cancellation/no-show/exception state | Booking plus BookingExceptionCase writers | Correct exception badge and action availability. |
| Admin finance status | `financialPostedAt`, BookingFinancialReview and related posting writers | Refresh displayed finance status without changing posting rules or financial history. |
| Displayed commercial values | BookingCommercialSnapshot / BookingCommercialRevision and relevant amendment writers | Refresh the effective authorized amounts, not just approval status. |
| Pickup/party/date fields and open detail data | Booking fields, pickup writers, travelers/documents/tags/requirements and related detail endpoints | Current saved details without overwriting an editor. Scope document/tag signals to fields actually rendered. |
| Displayed product/company labels | Product / PartnerCompany naming writers | Explicit coverage decision; refresh relevant active scopes without an all-tenant broadcast on each unrelated catalog edit. |
| Staff list membership and capability | BookingStaffAssignment, role/user/access changes | Added/removed rows and revoked actions respect current access. |
| Message unread counts and open messages | Notification read/archive/feed events and BusinessMessage writers | Preserve current message and badge behavior; no extra visible alerts. |

Deliverable: additive migration and tested coverage map showing the actual signal for each row above. Database-side invalidation must not mutate business records to force a refresh.

### Phase 2 — Extend the existing API stream

1. Extend the existing shared listener to subscribe to the second channel. Preserve the notification channel and all current cursor behavior.
2. Implement strict payload validation, matching schema, permission/scope routing and bounded fanout. Multiple sockets for one user should reuse authorization work within a dispatch pass.
3. Coalesce nearby changes for the same authorized recipients; retain a dirty marker rather than an ever-growing event list per connection. Slow clients must be disconnected and recover by snapshot.
4. Send only `bookings-changed` with `{}`. Booking notification preferences must not decide whether a data invalidation is sent.
5. Resync bookings on initial subscribe and after listener reconnection, including an unchanged notification cursor. Handle writes occurring during connection setup.
6. Preserve the existing 15-second heartbeat, access rechecks, stream cap, retry/backoff, disconnect cleanup, and `closeNotificationStreams` lifecycle. Stop timers/listeners when the last subscriber leaves.
7. Verify delivery across two API processes connected to the same schema. Do not accidentally implement a process-local-only solution.

Deliverable: backend stream integration tests passing without frontend changes or new test exceptions.

### Phase 3 — Centralize browser refresh scheduling

Use a small coordinator/hook for the shared BookingTable rather than adding more listeners with independent fetch loops. Keep it independent of unrelated application state.

The coordinator handles initial load, changed filters/search/page/locale, `refreshKey`, successful local actions, `notifications:changed`, `bookings:refresh`, connection recovery, foreground/focus, manual retry and the 60-second fallback.

Required contract:

| Situation | Behavior |
| --- | --- |
| Initial load or changed query/page | Start promptly for the new query. Abort obsolete requests and reject responses from older generations. |
| Remote event burst | Group with approximately 300 ms debounce; maximum coalescing wait 1 second. Under sustained remote activity, start at most one cycle per second. |
| A cycle is running | Mark dirty. Do not start a parallel cycle for the same query. After completion, schedule at most one follow-up subject to the rate limit. |
| Hidden document | Do not start automatic list/summary/detail refreshes from any event or fallback. Retain one dirty marker; cancel scheduled automatic work. Avoid applying a stale response when visibility/query changes. |
| Return to foreground | One current snapshot, coalescing focus, visibility and reconnect notifications. Explicitly reconcile even if no event was observed while hidden. |
| Local mutation or manual retry | Reconcile promptly through the same coordinator; coalesce its echoed remote event. Do not create a separate fetch path. |
| Unmount, changed account/company/access | Cancel queued work and abort reads; discard old-generation responses and private cached data as required. |
| Failed background fetch | Keep the last good snapshot with a quiet failure/retry indicator. No rapid retry loop or full-page empty/loading flash. |

A normal table cycle requests the existing current-page endpoint and summary endpoint in parallel: two HTTP requests, not necessarily two SQL queries. Use AbortController for both plus the existing generation protection. Validate both responses before applying the intended coherent UI state. These endpoints are not inherently one database snapshot; a concurrent write can temporarily separate their observations, so the pending follow-up/fallback must reconcile them.

Do not add aggressive 2–3 second polling, `window.location.reload()`, broad `router.refresh()`, a fetch of all bookings, or a new client data framework just for this feature.

Keep the generic notification listener initially because message unread counts and read/archive/reconnect behavior depend on it. Deduplicate it with booking signals. Removing unrelated notification-triggered refreshes is an optional later optimization only after a narrower replacement covers all these cases and has regression tests.

Deliverable: deterministic scheduler tests proving request bounds, latest-query correctness, foreground behavior and cleanup.

### Phase 4 — Preserve page, detail and editor state

1. Reconcile records with existing stable IDs/helpers. Keep last-good rows during refresh. Preserve search, dates, status filter, page size, scroll, focus and stable row action menus.
2. Review changing modal child keys in `booking-table.tsx`. Status or exception changes must not remount a stateful editor. Preserve legitimate reset-on-booking-ID-change behavior and test it; do not merely delete keys without replacing necessary synchronization.
3. Maintain an authorized selected-detail snapshot independently from the currently visible page. A selected booking leaving a filter/page must not erase an open detail or leave a deep-linked snapshot stale.
4. Refactor `BookingManifestPanel` loading to distinguish initial load/record switch from background refresh. Background refresh must not clear the detail/requirements or reset hotel/room input values. Add cancellation/generation handling there too.
5. Coordinate active child reads, especially `BookingPickupSummary`, to avoid fetching the same detail twice from notification and booking events. Only mounted/visible sections should reload their necessary endpoints. Fetch tags/options only when relevant, not on every booking event.
6. Separate latest saved/read-only data from dirty form state. For dirty forms, preserve typed values and the version the user actually reviewed. Show a small “This booking changed elsewhere; review the latest version before saving” notice when relevant.
7. Do not silently advance `expectedVersion` or reviewed version on a dirty decision/correction/pickup form. The manifest currently reports its loaded version to the parent; ensure a background reload cannot make an unreviewed decision appear current. Retain server conflict responses and require explicit review/rebase before a stale save.
8. If a booking becomes inaccessible, clear protected server data and explain that access changed. Preserve safe unsent user text only where it does not retain/display revoked protected content. Authorization takes priority over keeping a modal open.
9. If a row legitimately leaves the current filtered list, its anchored menu may need to close. Restore focus sensibly and keep independent dialogs/drafts intact. Do not promise that a menu remains attached to a removed row.
10. Handle the existing invalid-cursor conflict: a booking used as the cursor can leave the filtered result set. Add a specific typed/code path if needed, reset to the first page once, preserve filters and dirty dialogs, and show a quiet explanation. Do not treat every 409 as a pagination reset or create a retry loop.
11. Localize any new visible text and retain accessible focus/status behavior and desktop/mobile layouts.

React preserves state according to tree position, type and key; changing identity can reset it. `memo` can reduce rendering when props remain stable, but it is an optimization. Verify behavior and render cost rather than assuming stable row IDs solve both. [React state preservation](https://react.dev/learn/preserving-and-resetting-state), [React memo](https://react.dev/reference/react/memo)

Deliverable: no lost edits, stale record switches, modal flashing, list reset or accidental bypass of stale-version checks.

### Phase 5 — Measure performance and fix demonstrated hotspots

Start with a production web build and the same fixture/hardware before and after. Reuse existing request-duration and database-operation metrics. Do not interpret Prisma operation count as an exact SQL query count.

Required test profile: 10,000 synthetic bookings across several companies, page sizes 25 and 100, 20 visible browser/client sessions, 1–2 committed material booking changes per second for 60 seconds, and an additional short bulk burst. Include an ASSIGNED staff cohort, many unrelated unread messages, and a slow client. Record machine, database version/configuration, pool limit, client count, build mode and network conditions. These are proposed acceptance conditions, not a claim about production capacity.

| Measure | Initial acceptance target |
| --- | --- |
| Commit-to-visible status in real two-account tests | p95 at most 2 seconds under the declared healthy baseline profile; report median/p95 and sample count, aiming near 1 second in ordinary use. |
| Existing transport cost | No additional browser EventSource; one shared listener connection per API process. Include listener/job/request connections in the connection budget. |
| Single-query concurrency | At most one active table refresh cycle, containing its list and summary requests; at most one pending follow-up. |
| Short isolated burst | Ten hints arriving within 200 ms while idle result in one coalesced cycle. Use controlled timing so the test states its real conditions. |
| Continuous remote activity | No more than one new table cycle per second after initialization; one final reconciliation when dirty. Do not promise one refresh for events spread over several seconds. |
| Hidden-tab work | No newly started automatic booking-data GETs during a 65-second hidden period; one reconciliation on return. Existing shared notification heartbeats are expected. |
| Non-booking routes | Receiving a booking signal must not mount a booking table or fetch its list/summary. |
| Browser interaction | No lost keystrokes/focus/scroll; no new refresh-attributable tasks over 50 ms on the reference device, and no material typing/menu/scroll regression at 100 rows. Retain traces. |
| API overhead | Compare p95 under identical workloads; target no more than 10% regression in list/summary latency and booking-write latency. Report absolute values too; a slow baseline is not acceptable merely because it stayed slow. |
| Bounds and cleanup | Stable connection/timer/queue counts after tab churn, reconnect, burst and slow-client tests; no unbounded pending lists or authorization query growth per tab. |

Check the current unread-message query in `unifiedPage`: it can read unread notifications and associated messages beyond the visible booking page. If it causes the refresh budget to fail, restrict the work to relevant visible booking IDs with appropriate indexes/query structure. Preserve existing company/staff visibility, message deduplication, read/archive behavior and legacy deep-link resolution. Do not drop unread badges or silently change their meaning to make the benchmark pass.

Check summary groupBy/count and fanout authorization cost with query plans in the isolated schema. Add an index or narrow query only for demonstrated needs. Do not add a report projection, global lock/counter, cross-company cache, broad memo comparator or whole-table rewrite speculatively. If the first measurements fail, fix the cause and rerun the affected measurement; do not weaken the thresholds silently.

Deliverable: a small before/after evidence table and retained network/browser/query artifacts. “Feels fast” alone is not completion evidence.

### Phase 6 — Automated verification and final handoff

#### Database and API tests

- Real commit produces an event; rollback and uncommitted changes do not. No-op/lock-only writes do not cause storms.
- Every covered lifecycle/worker/related-table path in the inventory invalidates the correct scope, including disabled Partner BOOKING alerts.
- Wrong schema, wrong company, malformed/oversized payload and users without booking permission do not receive booking changes.
- ALL versus ASSIGNED staff routing works for both workspaces, including new and removed assignments, role edits, expiration, suspension and session deletion.
- Browser event data has no booking IDs/content/PII/amounts; notification cursor remains unchanged by booking-only events.
- Existing notification delivery, preferences, read/archive, initial sync and reconnect tests still pass; no extra bell item or email is created by live synchronization.
- Listener down/up, browser disconnect/reconnect, unchanged notification revision, initial subscribe race, multiple API processes, backpressure and shutdown all recover without leaks.

#### Browser tests

- Use two authenticated contexts and real API/database/SSE for Admin confirm → Partner badge and totals, with alerts enabled and disabled. An artificial `window.dispatchEvent` test is insufficient as the only proof.
- Cover direct confirmation, changes requested, resubmit, rejection/cancellation, normal automatic completion, readiness and permitted finance indicators. Test representative related-only writes.
- Verify Admin and Partner views, an ASSIGNED staff view, desktop and mobile. Keep existing notification/pickup browser regressions.
- Verify bursts, duplicates, one in-flight cycle, delayed old responses, filter/search/page/account changes, hidden/foreground, offline/reconnect and a deliberately lost event recovered by fallback.
- Open a draft, dirty correction, decision, collection or pickup form while another user changes the booking. Preserve inputs and tested stale-version protection; include an update that changes exception status and formerly changed a child key.
- Verify ordinary and deep-linked open details, row leaving filter, invalid cursor, removed assignment, transient list/summary/detail failure and recovery. Keep last-good data only while access remains authorized.
- Verify message unread count/read/archive behavior and that unrelated routes make no booking GETs.

Register the maintained live-booking tests in an explicit repeatable command (for example `pnpm test:bookings-live`) and the release verification path. Reuse existing isolated schema ownership/cleanup helpers and pinned runtime setup. This command was added during implementation review; see the review report for its current coverage and the remaining end-to-end scenarios.

Run focused checks while developing. At completion run typecheck, lint, i18n validation, relevant browser/API/access/editing tests and the full existing release gate against the final clean application commit. Use the normal isolated `TEST_DATABASE_URL`/`DATABASE_URL` setup and `pnpm release:check` described in the testing guide. Run one final required GitHub verification for the final source; avoid rebuilding images and rerunning the entire legacy suite after each small edit. Rebuild/reverify the release image once if producing a new release artifact.

Do not expand `RELEASE_KNOWN_FAILURES`, quarantine new failures, skip the new scenarios or turn required jobs advisory. Preserve the narrowly documented Package A statement-notification exception if it remains unchanged. Report it explicitly; do not call the entire platform issue-free. Existing advisory legacy-browser failures remain separate open work.

Deliverable: final source commit, changed-file list, actual test results, migration upgrade proof, performance comparison and remaining limits. Counts will change when tests are added; never copy the old Package A counts as evidence for new code.

### Phase 7 — Rollout and operational fallback

1. Apply the additive migration in the local/staging test environment, then run the real two-account smoke checks through the actual web proxy.
2. Confirm proxy buffering/timeouts and stream behavior, PostgreSQL reconnect recovery, authorized routing and request budgets on the intended deployment path.
3. Provide a simple, documented server setting to disable only the new booking push fanout if needed. Follow existing environment-validation conventions; keep the old notification feed and 60-second visible fallback usable. This must be an operational switch, not a new flag-management system.
4. Check mixed-version behavior: old clients ignore an unknown named event; new clients still work with the existing notification/fallback path if the new signal is absent. New code must not break if the migration is temporarily not yet emitting events.
5. Document application rollback with the additive trigger left in place where safe. Do not edit old migrations or financial history to roll back this UI feature.
6. Production migration/deployment is a distinct operational action. The implementer must not claim production readiness merely from local fixture tests or apply changes to live financial data as part of testing.

Deliverable: short runbook, smoke results and a tested booking-push disable/recovery procedure.

## 6. Expected user-visible results

| When this happens | What the user should see |
| --- | --- |
| Admin confirms | Partner sees Confirmed and applicable totals update without a manual refresh. |
| Admin starts review | Partner sees Under Review even when no alert was created. |
| Partner submits/resubmits or changes permitted saved details | Relevant Admin/Partner viewers receive current saved data. |
| Worker completes a booking | Completion changes appear for authorized viewers. |
| Readiness/exception/finance state changes | Relevant saved indicators and action availability update within the defined scope. |
| Booking alerts are disabled | Page data stays current; the user's alert/email preference stays respected. |
| Several bookings change close together | The page groups refresh work instead of firing one request cycle per hint. |
| User types in an editor during a remote change | Typed work stays intact; conflicts are shown before a stale action can be accepted. |
| User returns from another tab or a disconnect | One current snapshot catches up; the fallback remains available. |
| User loses assignment/access | The protected record/action disappears or closes appropriately. |

## 7. Definition of done

- [ ] Baseline and source coverage inventory recorded.
- [ ] Additive migration covers material row changes and uncovered related writers; populated-schema upgrade verified.
- [ ] One existing stream/listener reused; schema/company/permission/assignment routing tested.
- [ ] Alert preferences independent of live data; no duplicate alerts/emails.
- [ ] Initial, reconnect, listener reconnect, foreground and fallback recovery tested.
- [ ] One refresh coordinator; bounded work, cancellation and latest-query guarantees verified.
- [ ] Open details update; dirty forms and version safeguards survive remote changes.
- [ ] Cursor/filter membership/access-loss cases behave predictably.
- [ ] Real two-account browser test passes with Partner booking alerts disabled.
- [ ] Before/after performance evidence meets declared budgets, with no hidden-tab booking fetch loop.
- [ ] Focused tests and final release verification pass under existing documented exceptions only.
- [ ] Operational disable/recovery and final handoff documented; packages B–L remain untouched.

Do not call the work complete if only the SSE event exists or only the happy-path confirmation demo passes.

## 8. Copy this instruction to OpenCode

> Implement `D:\project\docs\live-bookings-implementation-plan.md` in the current repository. Start by reading the current source and applicable repository instructions, recording the baseline, and reproducing the notification-preferences gap. Complete the phases in order, including transactional coverage, permission/assignment routing, one bounded refresh coordinator, dirty-editor protection, recovery, real two-account browser tests and measured performance evidence. Reuse the existing notification SSE connection and PostgreSQL listener. Keep notification preferences independent of live data. Preserve Package A's exact existing exception; do not add exclusions or claim unexecuted checks passed. Do not start audit packages B–L, change business/financial rules, or test against application/production data. Provide the final commit, changed files, migration upgrade results, actual test output, before/after measurements and remaining limits. Work through routine implementation choices without repeatedly asking for confirmation; raise only a genuine missing business requirement or external blocker.

Estimate effort after Phase 0 identifies uncovered related writers and editor work. The pasted 2.5–4 day estimate is not verified; do not use it to omit required checks or promise a fixed completion time.
