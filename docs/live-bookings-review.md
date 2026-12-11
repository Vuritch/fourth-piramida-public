# Live bookings implementation review

Reviewed on 21 October 2026. Committed baseline: `10cee2fbbad43f5817d2432c6691c0af76c64e2a` on `Omar`. OpenCode's implementation and this review's repairs are local, uncommitted changes.

## Verdict

The reported local startup and corrupted-text problems are repaired. The main live-booking implementation exists, but the complete [implementation plan](live-bookings-implementation-plan.md) has not met its definition of done. Do not treat this as release certification or assume the remaining packages can start with live-booking acceptance complete.

The large plan pasted into the conversation was a design/handoff document. Its presence, checklists and proposed performance numbers were not execution evidence.

## What OpenCode implemented

- Forward migration `20261021120000_live_booking_invalidation`, with transactional booking/related-row triggers and assignment/access-related signals.
- Booking events over the existing notification SSE connection, a separate PostgreSQL channel, opaque browser payload and recipient routing.
- A browser refresh coordinator, cancellation, hidden-tab handling and cursor recovery.
- Background manifest loading, inline pickup editor protection and some modal identity fixes.
- Batched access resolution, a `BOOKING_PUSH_ENABLED` setting, and one database/HTTP integration test.

There was no completed baseline/coverage report, browser confirmation evidence or before/after performance report among the changed files.

## Problems found and repairs made

| Problem | Repair and result |
| --- | --- |
| API refused connections | Startup found one pending migration and stopped before opening port 4000. Validated the migration in an owned test schema, applied it to the configured local demo schema, and restarted the existing API watcher. Web session reads can reach the API again. |
| Corrupted English punctuation | Restored ellipses, dashes and separators corrupted as `â€¦`, `â€”` and `Â·` in BookingTable/BookingManifestPanel; removed accidental BOMs. Labels now match the intended English/localization keys. |
| Development table could stay loading | React effect replay disposed the first coordinator, but remembered query state prevented its replacement from loading. Reset query tracking for each coordinator and include locale in query identity. |
| Remote follow-up bypassed throttling | Initial/manual urgency remained set during work. Consume urgency when starting its request so subsequent remote hints respect the rate cap. |
| Shared fanout inherited one user's scope | A PG connection created during the first HTTP request can inherit that user's AsyncLocalStorage context. Execute shared routing outside that context, using explicit recipient checks. A test now starts with ASSIGNED staff and verifies a second company's ASSIGNED staff still receives its own changes. |
| Initial/reconnect hints bypassed booking permission | Route those hints through the same batched authorized dispatcher instead of calling every socket directly. Initial sync for an account without `bookings.view` is tested. |
| Reconnect test could terminate other listeners | Add a schema-specific PG application name and restrict termination to the owned test schema. |
| “Cross-process” test was mislabeled | It used two HTTP servers inside one Node process. Corrected its description; actual independent-process verification remains required. |
| Missing maintained regression checks | Added seven scheduler tests and two Chromium development-replay/burst/focus tests, `pnpm test:bookings-live`, and scheduler checks in release verification. |
| Stale localization and switch handoff | Synchronized the UI catalog and documented/passed through the booking-push environment setting. |

The migration adds functions/triggers; this repair did not reset application data or change financial posting rules. The existing schema guard correctly prevented starting against an older schema. Removing frontend errors or increasing retries would not solve that failure.

## Executed verification

| Check | Result |
| --- | --- |
| Fresh owned test schema | All 123 migrations applied; existing ownership helper cleans test schemas. |
| Configured local demo schema | The single pending migration applied successfully. |
| `pnpm typecheck` | All five workspace tasks passed. |
| `pnpm lint` | Passed. |
| `pnpm i18n:check` | Passed; 272 components/pages checked, zero untranslated code findings. |
| Scheduler tests | 7/7 passed: bursts, throttling, sustained work, hidden interval, cancellation, disposal and recovery. |
| `pnpm test:inputs` | 91/91 passed, including both new development StrictMode cases. |
| `pnpm test:partner-editing` | 23/23 passed. |
| Live-booking/notification integration | 2/2 passed: real PostgreSQL, HTTP and SSE; transaction/rollback, assignment/company isolation, disabled alerts, permission changes, schema isolation, reconnect and revocation. |
| Local HTTP | API health/readiness/session, web session proxy, and Partner bookings route returned 200. These probes used no user browser cookies and do not prove an authenticated rendered screen. |

The browser fixtures run the real BookingTable in Chromium, including React development effect replay. They do not replace the planned real Admin-confirm-to-Partner-browser end-to-end test.

An existing notification test initially raced the new delayed initial booking event. Its helper now waits for both initial event types, when enabled, before measuring subsequent recipient isolation. Its original assertions remain intact. No failure allowance was added.

Retained local diagnostics: `test-results/live-bookings-review-tests.log` and `test-results/live-bookings-review-typecheck.log` (generated, Git-ignored). These counts describe focused review verification, not a full release gate.

## Remaining work before full completion

1. Complete the source/writer coverage inventory and representative related-only/delete/scope-change tests. Trigger presence alone does not prove coverage.
2. Add real two-account browser confirmation tests with BOOKING alerts enabled and disabled, plus normal automatic completion. Review-start actions were removed by product decision.
3. Expand remote-update tests for dirty editors, access loss and out-of-order detail reads. Existing editing tests do not prove every live scenario.
4. Synchronize independently opened detail headers/actions. `booking-table.tsx` prioritizes retained `linkedManifest.row` when updating `selectedSnapshot`, so a deep-linked header/action snapshot can remain stale while the manifest body updates. A selected booking outside the current page also needs authoritative parent metadata updates.
5. Review cursor conflict typing: the current GET handler treats any 409 with a cursor as a pagination conflict; the plan requires a specific contract and bounded recovery.
6. Verify actual separate API processes. Two HTTP listeners in one process share the same client/module state and do not prove replica behavior.
7. Run the declared 10,000-booking/20-viewer performance profile and record before/after latency, browser work, requests and connections. The unread lookup still reaches beyond visible rows; an open detail also starts child reads. Acceptable performance at that load has not been established.
8. Exercise the booking-push disable/recovery switch, deployment proxy behavior, controlled populated-schema preservation, and remaining backpressure/cleanup scenarios.
9. Capture a final clean source commit and run the full required release/GitHub verification after acceptance work. This review did not commit/push changes or run a full build/image/CI cycle.

Package A's existing exception and advisory-browser limitations are unchanged. No new exemptions or financial rules were introduced. Packages B–L were not started.

## Repeat the focused checks

Use the pinned runtime and isolated database rules from the testing guide:

```powershell
& .\scripts\with-project-node.ps1 pnpm test:bookings-live
& .\scripts\with-project-node.ps1 pnpm test:inputs
& .\scripts\with-project-node.ps1 pnpm test:partner-editing
& .\scripts\with-project-node.ps1 pnpm typecheck
& .\scripts\with-project-node.ps1 pnpm lint
& .\scripts\with-project-node.ps1 pnpm i18n:check
```

The live-booking command creates/cleans its isolated test schema. Never manually run those integration files against the demo or production schema. `BOOKING_PUSH_ENABLED=false` in the API environment, followed by an API restart, disables the added booking push while preserving the notification feed and visible-tab fallback. Its full deployment recovery exercise remains outstanding.
