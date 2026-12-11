# Admin and Partner workspace audit — 26 October 2026

Follow-up: the findings below describe the pre-fix audit. The [remediation report](D:/project/docs/workspace-access-notifications-documents-reports-fixes-2026-10-26.md) records the implemented fixes and their passing regression results.

The tested access boundaries are working, but the four areas are **not ready for a “no issues” sign-off**. This audit found **12 actionable findings**: one high-priority approval blocker, ten medium-priority findings, and one lower-priority post-upload message problem. The missing review-start control is a workflow gap whose intended product behavior needs confirmation; it is included in the medium-priority count, rather than being presented as an authorization vulnerability.

The most important fixes are the approval-only staff dead end, misleading report counts/cancellation grouping, and an email worker that can overwrite a newer delivery result. Several normal workflows and difficult concurrency/security cases passed. Passing those tests does not establish that every possible input or production configuration is bug-free.

This was an **audit**, not a remediation pass. Application source was not edited. Existing uncommitted work was preserved. All mutation fixtures used owned local test schemas; the existing application database was inspected under an enforced read-only transaction. No deployment or external message was sent.

## Scope and exclusions

Included: Platform Admin, Platform Staff, Partner Admin, Partner Staff; company and assigned-booking boundaries; direct pages/APIs; suspension, expiry and permission changes; notifications and nonfinancial approval queues; documents, document deadlines and vouchers; operational dashboards, booking reports and CSV exports.

**Finance and payment workflows were excluded**, as requested. Wallet/top-up/payout/payment/settlement workflows, financial approvals and financial statements were not audited. Existing shared report tests exercise synthetic reporting projections and currency separation; they are not a financial workflow sign-off. Staff visibility checks verify that restricted financial fields stay hidden.

The evidence reflects the local source/worktree and production builds used during this audit, not a deployed production release. Audit date is 26 October 2026, Africa/Cairo; some machine-readable timestamps are UTC on 25 October.

## Test results and how to interpret them

| Verification | Result | Evidence |
| --- | --- | --- |
| API and web production builds | Passed | `api-build.log`, `web-build.log` |
| Selected access/notification/document unit tests | 34/34 test records passed | `unit-baseline.log` |
| Fresh-schema service integration run | 145/145 records passed; zero skipped | `services-isolated.log` — 131 shared records plus 14 isolated mail records |
| Independent fresh-schema access/MFA rerun | 13/13 records passed; overlaps the integration run | `access-isolated.log` |
| Team access, authentication recovery, status correction and search component/browser checks | 63/63 passed | `component-browser.log` |
| Targeted scope/report/notification/voucher probes | 6/6 observational records completed | `api-probes-final.log`, `api-observations.json` |
| Targeted document HTTP probes | 4/4 observational records completed | `document-edges.log`, `document-observations.json` |
| Additional report boundaries/export/CSV tests | 5/5 records passed | `report-edges-final.log`, `report-edge-observations.json` |
| Current-control signed-in document/notification browser replay | **22 passed, 5 failed** | `current-browser-final.log`, `current-browser-report.json` |
| Focused document recovery/RTL follow-up | 5 observational probes completed; confirmed the four overflow failures and the post-save message issue | `supplement-browser.log`, `document-ui-supplement.json` |
| Targeted signed-in workspace UI probes | 8 observational probes completed | `ui-probes.log`, `ui-observations.json` |
| Activity history replay using the current default-filter behavior | 4/4 passed | `activity-browser.log` |
| Delayed email worker race | Reproduced incorrect overwrite of SENT with EXPIRED | `mail-race-verified.log`, `mail-race-observation.json` |
| Voucher PDF rendering | English, Arabic, Polish, German and a long-content sample rendered and visually inspected | `voucher-*.pdf`, `voucher-*.png`, `pdf-text-verification.json` |

All evidence names above resolve inside [the audit artifact folder](D:/project/artifacts/workspace-audit-2026-10-26).

Test-record counts include parent tests and nested subtests; they are not a count of unique business scenarios. Overlapping reruns are not added into a headline total. Observational probes deliberately assert or record an observed defect, so a passing probe does **not** mean the corresponding feature is correct.

The five current-control browser failures represent two findings: four Admin/Partner Arabic light/dark overflow failures (A10), and one incorrect post-upload error message (A12). The three real-session notification browser journeys all passed, including the polling fallback.

An earlier 68-case browser batch was stopped after completed case 42 because many tests still targeted retired controls. A separate Upload button is now automatic upload on file selection; Required Documents replaces the old entry point; history now initially selects Booking changes rather than All activity. Those stale expectations were corrected **only in audit copies**, and the relevant outcome assertions were rerun. Original tests remain unchanged. The partial batch is not reported as 68 completed cases, and its obsolete-selector failures are not counted as application bugs. Its two access journeys and eleven additional approval resource/error/selection checks passed.

Initial integration attempts also exposed fixture/origin configuration problems and global-queue interference from a reused populated schema. The final 145-record service result came from a fresh schema and supersedes those contaminated runs. The email race below is a separate controlled reproduction, not one of those fixture failures.

## Findings requiring fixes or a product decision

Priority meanings: P1 blocks a normal authorized workflow; P2 produces incorrect behavior/data or an important usability/accessibility/recovery gap; P3 improves clarity without losing the saved operation.

| ID | Priority | Area | Finding | Affected users |
| --- | --- | --- | --- | --- |
| A01 | P1 | Permissions / approvals | Approval-only staff cannot confirm an otherwise eligible booking | Platform Staff with approval permission but no document capability |
| A02 | P2 | Reports | “Confirmed Bookings” counts every approval state | Admin and Partner report viewers |
| A03 | P2 | Reports / exports | Cancellation is missing from report state dimensions | Admin and Partner report viewers/export users |
| A04 | P2 | Permissions / exports | View-only staff see an enabled export that returns 403 | Staff with report view but no export permission |
| A05 | P2 | Notifications | A recovered feed retains its old load error | Admin/Partner notification users |
| A06 | P2 | Document validation | Blank passenger header silently selects passenger zero | Document upload API clients; both workspaces use the parser |
| A07 | P2 | Error recovery | Malformed successful report/notification data replaces the entire workspace with a global error page | Report and notification users; injected response fault |
| A08 | P2 | Accessibility | Notification timestamps fail normal-text contrast | Desktop notification users |
| A09 | P2 | Approval workflow gap | No UI control starts initial/amendment review despite supported backend states | Platform reviewers; Partner sees the resulting review state |
| A10 | P2 | Mobile / Arabic | Booking details header overflows and clips long valid values | Admin and Partner, Arabic RTL, light/dark, 320px |
| A11 | P2 | Email delivery state | An older worker can overwrite a newer SENT result as EXPIRED | Operational email recipients and queue administrators |
| A12 | P3 | Document errors | A saved upload can be described only as a failed read/upload error | Document users after a successful save followed by a failed refresh |

### A01 — Approval permission does not provide the document read needed by the confirmation UI

**Observed:** A valid role containing `bookings.approve` and its normalized dependencies can open Approvals and load the booking. The document request returns 403 and **Confirm & lock booking stays disabled**. The permission dependency graph does not include `bookings.documents`, while the confirmation UI requires a successful document read. This is a UI/permission-contract mismatch: the API correctly protects the document endpoint, but the resulting permitted role cannot finish its advertised task.

**Reproduce:** Create Platform Staff with approval capability and no document capability; submit an eligible booking with held capacity; open its approval link. The document resource is forbidden and confirmation cannot proceed. Adding unrelated owner privileges should not be necessary.

**Expected/fix:** Decide the minimum document visibility needed to approve. Give approvers an appropriate read-only resource, or explicitly model and explain the required dependency. Do not automatically grant document editing/review powers merely to solve a read dependency. The amendment approval path has the same successful-document-resource condition and should receive the same regression coverage.

**Acceptance:** The minimal advertised approver role can confirm an eligible booking; a user without approval permission still cannot confirm through the page or a forged API call; document editing/review stays separately restricted.

**Source:** [permission dependencies](D:/project/packages/access/src/index.ts:12), [confirmation resource gates](D:/project/apps/web/components/approval-queue-workspace.tsx:1283). **Evidence:** `ui-observations.json` → `approval-permissions`, including denied document URL and `confirmDisabled: true`.

### A02 — “Confirmed Bookings” displays an all-state total

**Observed:** A fixture with eight bookings displayed **8 Confirmed Bookings**. Those eight include drafts, submitted, changes requested, rejected and withdrawn bookings. Only three have approval state CONFIRMED; one of those is fully cancelled, leaving two active confirmed bookings. The nearby copy also says analytics reflect confirmed bookings, while the underlying aggregation does not apply that restriction.

**Reproduce:** Report on a date containing multiple approval states. Compare the headline with the state breakdown/database. The UI sums every `bookingStates[].count`.

**Expected/fix:** Either rename the headline and accompanying copy to All bookings, or calculate a defined confirmed-booking metric. If the metric means active confirmed bookings, exclude full cancellation/no-show as appropriate and expose completed bookings separately. The chosen definition must be shared by headline, table and CSV.

**Acceptance:** Drafts, rejections and withdrawals never inflate a card labelled Confirmed; the fixture shows 8 for All bookings, 3 for approval-confirmed, or 2 for active confirmed according to the explicitly selected definition.

**Source:** [all-state sum](D:/project/apps/web/components/report-workspace.tsx:208), [label](D:/project/apps/web/components/report-workspace.tsx:473). **Evidence:** `api-observations.json` → `report-statuses`, `ui-observations.json` → `report-label-export`, `report-edge-observations.json` → database count reconciliation.

### A03 — Report grouping hides cancellation state

**Observed:** Reports group only by approval/completion status. A fully cancelled booking whose original confirmation is preserved appears inside `CONFIRMED/NOT_READY`, together with active bookings. CSV uses the same incomplete dimension. A viewer cannot identify or reconcile cancellation totals from the result.

**Expected/fix:** Include exception status/effective operational status and relevant cancellation distinctions in the projection and CSV. Preserve the booking’s original approval history while making its current state visible. Define partial cancellation passenger totals explicitly; add fixtures for partial cancellation, full cancellation, no-show, completed and completed-with-missing-requirements.

**Acceptance:** A cancelled confirmed booking has a distinguishable report/export row and does not silently contribute to an active-confirmed metric. UI/API/CSV totals reconcile under identical filters.

**Source:** [grouping](D:/project/apps/api/src/modules/reports/report.service.ts:39), [projection](D:/project/apps/api/src/modules/reports/report.service.ts:68), [CSV](D:/project/apps/api/src/modules/reports/report.service.ts:94). **Evidence:** `api-observations.json` → `report-statuses`, `partner-report.csv`.

### A04 — Export button ignores the viewer’s export capability

**Observed:** Report-view-only staff see an enabled Export CSV link. Clicking/requesting it returns 403. The backend denial is correct; the page offers an action the role cannot perform.

**Expected/fix:** Hide export or disable it with an explanation when export permission is missing. Update the action when permissions change. Preserve backend enforcement.

**Acceptance:** View-only staff can read the report without a misleading enabled export. Granting `reports.export` makes export work within the same scope; removing it blocks the API again. A positive probe already confirmed that assigned staff with the permission receive only their one assigned booking and no restricted financial rows.

**Source:** [export link](D:/project/apps/web/components/report-workspace.tsx:244). **Evidence:** `ui-observations.json` → `report-label-export`, `report-edge-observations.json` → `assigned-authorized-export`.

### A05 — Notification load error survives successful recovery

**Observed:** An initial 503 displays a load error. After service recovery, selecting Bookings successfully loads real notifications, but the previous error remains visible. Successful fetch branches update the feed without clearing the associated error.

**Expected/fix:** Clear the feed error when the current request succeeds. Keep preference/action errors separate so a feed refresh does not erase a different failure. Add a direct Retry action; Dismiss alone does not retry.

**Acceptance:** Initial failure → successful filter change, polling refresh or explicit retry yields current records with no stale feed error. A later genuine failure still displays a useful message.

**Source:** [feed load](D:/project/apps/web/components/notification-workspace.tsx:185), [filter fetch](D:/project/apps/web/components/notification-workspace.tsx:208). **Evidence:** `ui-observations.json` → `notification-recovered-stale-error`, `errorStillVisible: true`.

### A06 — Empty passenger ordinal is converted to zero

**Observed:** A passenger-scoped upload with header `x-passenger-ordinal: ""` is accepted with HTTP 201 and stored with `passengerOrdinal: 0`. It silently attaches to Adult 1 instead of rejecting an empty selection. The current UI normally supplies a valid ordinal, but direct clients and malformed requests can hit this shared parser.

**Expected/fix:** Validate a nonblank integer string before numeric conversion. Reject empty/whitespace values with a field-specific 400 message such as “Choose a passenger for this document.” Continue checking that the selected passenger exists and the frozen rule applies.

**Acceptance:** Empty, whitespace, negative, decimal, NaN and out-of-party values cannot create a document. Valid ordinal zero must remain accepted.

**Source:** [upload header parser](D:/project/apps/api/src/modules/bookings/booking-draft.routes.ts:1116). **Evidence:** `document-observations.json` → `blank-passenger-ordinal` shows expected 400 versus actual 201/ordinal zero.

### A07 — Malformed successful responses crash the workspace

**Observed under fault injection:** Returning HTTP 200 with `{ "data": {} }` for report summary or notification feed produces a rendering exception and the global “We couldn't load this page” fallback. The report filters or notification workspace are replaced instead of retaining a local recoverable error state. Normal server responses in the tested journeys were well formed.

**Expected/fix:** Validate response shape at the API-read boundary before storing it in component state. Keep the workspace, filters and navigation available, with a local message and retry control. The document resources already demonstrate this behavior in the passing malformed-response checks.

**Acceptance:** Missing arrays, wrong field types and nested malformed objects produce a contained retry state; a subsequent valid response restores the workspace without a full page reload.

**Source:** report and notification workspace fetch/render boundaries. **Evidence:** `ui-observations.json` → `malformed-report`, `malformed-notifications`, including page errors and fallback text. This is a resilience defect, not evidence that the normal API currently returns malformed data.

### A08 — Low-contrast notification timestamps

**Observed:** Automated contrast analysis found desktop timestamp text at approximately **3.07:1**, below the 4.5:1 requirement for its normal 11px text. The reduced-opacity muted foreground is responsible. The scan was collected before changing to mobile, despite its evidence record being named `notifications-mobile`.

**Expected/fix:** Use an accessible foreground token/opacity for the timestamp in all card states and both themes.

**Acceptance:** Read/unread notification timestamps meet at least 4.5:1 in light/dark themes, including hovered and selected backgrounds. Keep a keyboard and contrast check in the notification UI test.

**Source:** [timestamp class](D:/project/apps/web/components/notification-workspace.tsx:417). **Evidence:** axe violation nodes and measured ratios in `ui-observations.json` → `notifications-mobile`.

### A09 — Review-start capability is inaccessible from the queue

**Historical finding, superseded by the Admin's product decision:** Review-start operations originally existed without a visible UI entry point. The Admin subsequently requested removal of that step. Both start actions and their backend operation are now removed; decisions happen directly. This finding no longer calls for adding a review-start button.

**Product decision/fix:** If reviewers should claim/start a review, restore a clearly permissioned control within the existing queue/detail panel. If the product intentionally removed this step, formally simplify the states/copy and retire the obsolete expectation. A separate page is unnecessary.

**Acceptance:** There is one documented way to reach the intended review state; its count/badge updates for Admin and the Partner sees the corresponding supported state. A second reviewer or stale request cannot overwrite a newer decision.

**Source:** [review action handler](D:/project/apps/web/components/approval-queue-workspace.tsx:1101), [unused UI capability](D:/project/apps/web/components/approval-queue-workspace.tsx:1291). **Evidence:** `browser-baseline-results/delivery1-approval-queue-a-1c4e4-t-first-confirm-or-withdraw/error-context.md`. This is a missing workflow control/product-contract issue, not an unauthorized-access bypass.

### A10 — Arabic mobile booking header clips valid values

**Observed:** At 320px, the dialog itself remains correctly positioned at x=12…308, but its inner width is 294px and scroll width is 298px. Long allowed guest/company values in the header cannot wrap and extend beyond their containers. Reproduced for Platform and Partner, light and dark. Some assignment labels also overflow their smaller containers on the Platform view.

**Expected/fix:** Apply proper shrinking and wrapping to metadata chips, guest/company labels and assignment rows. Check RTL direction and long email/company strings. Truncation should be deliberate with a way to reveal the full value, rather than accidental clipping.

**Acceptance:** At 320/375/430px in both directions/themes, the dialog and visible header/assignment content stay inside their bounds. The Required Documents panel controls themselves passed the focused bounds checks once the header failure was recorded separately.

**Source:** [guest chip](D:/project/apps/web/components/booking-table.tsx:2538), [company chip](D:/project/apps/web/components/booking-table.tsx:2555), assignment rows within the booking manifest. **Evidence:** four failures in `current-browser-final.log`, measurements in `document-ui-supplement.json`, screenshots in `supplement-browser-results`.

### A11 — Revoked-access mail branch is missing worker ownership checks

**Controlled reproduction:** Worker A claimed an email and paused after reading a recipient’s revoked access. Its lease was advanced to expired in the test, simulating a worker delayed longer than the 180-second lease. Access was restored; worker B claimed attempt 2, sent once and saved SENT. When A resumed, its revoked-access branch overwrote the same row as EXPIRED with `RecipientAccessRevoked`, leaving a nonnull `sentAt` on an expired record.

**Impact:** The queue reports an email as expired even though it was delivered. Retry/support decisions and delivery statistics become unreliable. This probe sent through a synthetic callback once; it does not demonstrate duplicate delivery or delivery to an unauthorized recipient.

**Cause/fix:** That branch uses an unconditional update by ID. Other completion branches use status/attempt guards. Require the row to still be SENDING with the worker’s claimed attempt before expiring it; handle a lost claim without changing the newer result. Make returned counters reflect actual terminal transitions consistently.

**Acceptance:** The exact delayed-worker test leaves attempt 2 SENT with one send; stale success/failure/revocation/security-expiry/voucher-expiry branches all respect the current claim. Preserve concurrent retry protections that already pass.

**Source:** [unconditional revoked-access update](D:/project/apps/api/src/mail.ts:306). **Evidence:** `mail-race-observation.json`: before `{status: SENT, attempts: 2}`; after `{status: EXPIRED, attempts: 2, lastError: RecipientAccessRevoked, sentAt: ...}`; `sendCalls: 1`.

### A12 — A committed upload loses the “saved” recovery explanation

**Observed under a post-save read failure:** The document is saved once. Its following list read returns 503. Instead of the intended “Change saved. Reload document details before continuing,” the panel shows only “Read failed after upload” and Reload document details. The upload catch also uses the Upload Error toast title. Competing resource refresh/error state can replace the more useful committed-save explanation.

**What still works:** Reload recovers and the database still contains exactly one file. The focused follow-up verified that it does not repeat the upload.

**Expected/fix:** Separate mutation status from resource-refresh status. State “Document saved. We couldn't refresh the document list. Reload document details.” Avoid describing a saved operation as an unsuccessful upload.

**Acceptance:** Successful POST + failed GET clearly preserves the saved result, offers a read retry, and never resubmits the file. A genuinely failed POST must still say the upload failed.

**Source:** [refresh recovery message](D:/project/apps/web/components/booking-document-panel.tsx:120), [upload/error flow](D:/project/apps/web/components/booking-document-panel.tsx:228). **Evidence:** current browser failure 1 and `document-ui-supplement.json` → `committed-upload-recovery`, `documentsCommitted: 1`, `reloadWithoutResubmit: true`.

## Verified working behavior

“Passed” below means the listed scenario passed its local test. It does not erase the exceptions above or guarantee every combination of permissions, data and external services.

### Roles, company separation and direct access

| Role/scenario | Verified result |
| --- | --- |
| Platform Admin | Authorized cross-company booking access succeeds; creates/selects roles and staff in the intended existing Partner company |
| Platform Staff, assigned scope | Assigned booking and document context return 200; unassigned and foreign-company booking IDs return 404; owner-only team/assignment administration is denied |
| Partner Admin | Own-company booking access works; another Partner’s booking/document is unavailable; Platform endpoints are forbidden |
| Partner Staff, assigned scope | Assigned booking/document context works; other own-company bookings and other-company records are unavailable; reports count only assigned bookings |
| Anonymous caller | Protected booking/readiness access returns 401/403 as appropriate |
| Minimal tour-view staff | Platform and Partner landing pages use StaffHome successfully, without the feared unauthorized full-dashboard API requests |
| Report view without export | Report can be read; forged export API call is denied, despite A04’s misleading button |
| Report export with assigned scope | Export succeeds and includes only assigned bookings; attempted Partner-company override is rejected |

Additional passed cases:

- Permission dependencies/workspace restrictions normalize consistently; unknown sensitive API families remain owner-only.
- Scope is applied before list counts/pagination, including related records, search, overview and notifications.
- Staff cannot become workspace owners by editing role data or by calling owner administration endpoints.
- Suspended/expired access is rechecked on requests. Extending expiry does not remove an independent suspension.
- Removing an assignment immediately blocks later booking/document/prepared-voucher access.
- Role edits use versioning; deletion conflicts and session revocation behave correctly.
- Invitation creation, impact preview, resend, revocation, expiry and single-use acceptance preserve Partner/company scope.
- Last-active-owner concurrent removal protection works.
- Platform Staff are subject to the configured mandatory MFA policy just as owners are; separate browser fixtures disabled mandatory MFA only to exercise other workflows.
- Team tabs, permission previews, draft retention after failed saves, mobile/RTL team layouts and authentication-recovery controls passed.

Read-only inspection of the existing application found 29 users, including seven staff; no invalid staff role/workspace/company configuration; four booking assignments with no cross-company Partner Staff assignment. There were 63 bookings and seven document records at inspection time. These are configuration checks, not proof all historical data is correct.

### Notifications and nonfinancial approvals

- Notification rows are recipient-scoped; another user cannot mark/read/archive someone else’s record.
- Assigned staff do not receive an unassigned booking notice: the database suppresses the invalid insert as well as protecting reads.
- Mark-read/archive operations are idempotent; archived/default-feed behavior is consistent.
- Selected pagination remains stable while live inbox changes arrive.
- Read/archive changes synchronize across tabs; reconnect catches up; notification links open the authorized booking.
- Polling refreshes the bell/inbox when streaming is unavailable; the real-session fallback journey passed after approximately 37 seconds.
- Stream cursors are recipient-bound and validated; access revocation/expiry closes streams.
- Recipient fan-out respects role, company, assignment and categories. Routine booking/pickup preferences are independent.
- Mandatory departure/completion warnings still reach the relevant Admin and Partner even when routine notices are muted.
- Booking notifications queue recipient-language emails once; retry/deduplication keeps readable audit evidence.
- Legacy notification links resolve in bounded pages without another tenant’s booking leaking.
- Approval resources fail independently with scoped retry. Malformed amendment data cannot hide a pending amendment.
- Switching bookings cannot let a late response replace the newly selected booking’s sections.
- Failed amendment decisions preserve the pending proposal and confirmed booking for retry.
- Confirmed commitment remains independent of proposed amendments; rejected/withdrawn/stale proposals do not silently change the confirmed booking.
- Request/approval/rejection/withdrawal/expiry and stale-decision handling passed in the amendment and restoration service suites, apart from A09’s inaccessible review-start UI.
- Queue failure injection does not silently treat an unreadable document resource as a safe-to-confirm result; A01 must fix the valid-role contract without weakening that protection.
- Durable mail queue expiry, security-token redaction, corrupted envelope handling, retry CAS, bulk retry progression, audit rollback, normal attempt fencing and shutdown/drain tests passed. A11 exposes an additional branch absent from the otherwise-passing suite.

### Documents, deadlines and vouchers

- Valid files upload and download with exact bytes, attachment headers and `nosniff` protection.
- Unsupported content, oversized files, unknown requirements, out-of-party ordinals, negative/decimal ordinals and malformed encoded names are rejected. A06 is the empty-string exception.
- Missing passenger selection and inapplicable age-category slots return a conflict; an infant marked NOT_REQUIRED does not become a false missing requirement.
- Passenger selectors remain available after uploading one passenger’s file.
- Duplicate uploads retain one active file, including concurrent contention; the losing storage write is compensated.
- Document rejection retains reason, reviewer and time. Partner can replace a rejected file during a pending amendment without changing the confirmed booking version.
- Short review reasons, unauthorized Partner review, stale review versions, duplicate reviews and remove/review contention are protected.
- Document, waiver and readiness endpoints enforce authentication, company and assignment boundaries.
- Completed, departed, cancelled and no-show bookings do not reopen document/waiver editing.
- Frozen requirement rules are used after confirmation; later catalog changes do not inject new requirements into an existing commitment.
- Optional documents do not become required; party-specific waivers and adult/child/infant applicability are handled.
- Controlled-time service tests verify 12-hour warnings, missing-state persistence and departure cancellation, with notice deduplication and appropriate Admin/Partner recipients.
- Readiness work survives restarts, retryable evaluation failures and bounded worker batches; malformed frozen rules fail closed into an attention state.
- An upload/readiness transition is not rolled back by notification delivery failure, and retries do not duplicate recipient notices.
- Completion covers all-ready, optional, waived and missing hotel/room/document combinations without silently reopening editing.
- A retention-claimed file is unavailable with a clear 24-hour retention-policy conflict.
- All four document resource reads handle a 503 or malformed 200 as visible local errors and recover after reload; malformed mutation successes are not reported as valid file/review changes.
- A fresh voucher uses the frozen tour title and the approved current guest/pickup details; the probe verified Approved New Guest and room 702 after approval.
- Prepared voucher tickets bind to actor, tenant, document and kind, permit download-manager retries, expire and enforce cache bounds.
- Wrong actor/company cannot use a prepared download; removed assignment returns 404, suspended/expired staff return 403.
- Public verification masks guest data without valid possession proof; the matching proof returns the authorized verification view. QR artwork renders; physical phone-scanning was not part of this audit.
- Cancelled, no-show and completed voucher templates stop advertising normal admission in the template tests.
- English, Arabic, Polish and German vouchers rendered cleanly in the samples inspected. Arabic shaping/RTL, reference, guest counts and QR placement remained readable.
- A long sample with a 200-character title, 160-character lead name, 18 passengers and 80 repeated instruction sentences rendered across three pages. Text extraction found all 80 sentences and Traveller 18; all three rendered pages were inspected. Its sparse third page is an optional pagination improvement.

### Dashboards, reports and exports

- Staff landing pages render their permitted workspace content and hide owner/team administration.
- Report API state totals reconcile with the same scoped database rows: eight in the controlled Partner fixture. The problem is the headline definition and missing cancellation dimension, not arithmetic loss in that aggregation.
- Assigned-scope reports and successful CSV exports include only assigned bookings.
- Partner-company override attempts are rejected; unauthorized export remains blocked at the API.
- Empty periods return empty state/product arrays without invented bookings.
- Invalid calendar dates, reversed ranges and overlong ranges are rejected; the 367-day inclusive limit and leap-day acceptance passed.
- Service-date bounds use the documented inclusive date range and exclusive next-day boundary. Report projection tests preserve date/currency separation; no payment-workflow conclusion is drawn from them.
- Financial report fields remain empty for staff without the relevant capability.
- CSV safely quotes commas/newlines/double quotes and protects untrusted formula-like labels.
- Report date controls, mobile page width at 320px and the scoped report accessibility scan passed.
- Activity histories paginate 137 amendment requests/decisions plus the creation/snapshot events without duplicate event IDs; Admin sees permitted private detail and Partner does not. Selecting All activity is necessary because Booking changes is now the default.
- Activity service outages and malformed nested values display a local error and recover through read retry without changing the booking version.

## Additional enhancements

These are separate from the twelve findings. They can be implemented within existing workspaces/dialogs; no dedicated new page is needed.

1. **More specific validation copy.** A reversed report range currently says only “Choose a range of at most 367 calendar days.” Say the end date must be on/after the start date. Invalid document header/name cases can say “correct the highlighted fields” with an empty `issues` array; return the actual field/header issue and a usable message.
2. **Consistent role identity.** The workspace header calls both owner/staff contexts Platform Admin or Partner Admin in some locations. Keep portal branding, but show the actual staff role/scope consistently beside the user identity.
3. **Finish Arabic UI coverage.** The tested readiness messages translate, but surrounding controls such as Required Documents, Travelers & Pickup and some pickup copy still mix English with Arabic. Consolidate these through the existing localization system. Voucher passenger-age suffixes also merit a translation pass.
4. **Explicit notification recovery.** Add Retry beside a feed failure and distinguish stale cached content from a fully refreshed inbox. Optional high-priority live toasts may help urgent notices; their absence is not counted as a defect because current delivery uses bell/inbox updates.
5. **Explain report definitions.** Show what All/Confirmed/Active/Completed/Cancelled means near the cards, use identical definitions in CSV, and include applied filters/export generation time. Implement alongside A02/A03.
6. **Improve long voucher pagination.** Keep the footer/agency block with preceding content when possible to avoid a mostly empty last page. Content was retained in the tested long sample.
7. **Maintain the browser suite.** Update the original tests to current controls/filter defaults, then retain the newly reproduced permission, empty-header, post-save error, worker-race and RTL cases as regressions. Audit copies are evidence, not a permanent replacement for maintained project tests.

## Recommended fix order and regression gate

1. Fix A01 first: minimal approver role must complete confirmation while document edits stay protected.
2. Fix A11 and A06: fence every mail state transition and reject blank passenger identity input.
3. Fix A02/A03/A04 together: align report definitions, cancellation grouping and export visibility, then compare UI/API/CSV under all four roles.
4. Fix A05/A07/A12: make errors local, accurate after saved mutations, and cleared only by the relevant successful recovery.
5. Fix A08/A10 and finish localized copy; rerun measured 320px RTL bounds, keyboard checks and contrast in both themes.
6. Resolve A09’s intended review lifecycle and update UI/backend state contracts and tests together.

The final regression gate should include all four roles, ALL/ASSIGNED scopes, both companies, direct API attempts, permission removal mid-session, suspension/expiry, duplicate/stale/concurrent requests, normal and failed reads, and the report state matrix including partial/full cancellation. Re-run the existing green suites plus the specific failing reproductions after remediation.

## Limits and follow-up verification

- Live SMTP inbox placement, provider delivery receipts/bounces, DNS configuration and real mailbox rendering were not tested. Mail transport was mocked/local; durable queue and error handling were tested.
- Production storage credentials, cloud signed URLs and production antivirus/scanner deployment were not exercised. Local file content/storage/access behavior was tested.
- Background jobs were invoked directly in controlled service tests. Production scheduler deployment, uptime and timing over a real 12/24-hour wait were not certified.
- Real-session end-to-end tests used Chromium. Safari, Firefox, iOS/Android hardware, a physical QR scanner and the operating-system report print dialog were not audited.
- Arabic mobile coverage included both roles/themes; PDF rendering included four locales. This is not a claim that every translation or every viewport has been visually inspected.
- The current report browser failures remain unresolved in application code. Audit copies that record failures must not be treated as a green release gate.
- No cross-company or assigned-booking authorization bypass was found in the tested cases. That is a bounded result, not a security certification.
- Cleanup removed the owned audit schema containing 1,501 accumulated synthetic booking fixtures and 36 registered local upload files. The four named audit schemas were absent afterward. Existing application data was not changed. Cleanup and reproducibility details are recorded in `cleanup.json` and `evidence-index.json` alongside the retained artifacts.

## Evidence navigation

Start with [structured findings](D:/project/artifacts/workspace-audit-2026-10-26/findings-final.json), [API observations](D:/project/artifacts/workspace-audit-2026-10-26/api-observations.json), [UI observations](D:/project/artifacts/workspace-audit-2026-10-26/ui-observations.json), [document validation](D:/project/artifacts/workspace-audit-2026-10-26/document-observations.json), [document recovery/RTL](D:/project/artifacts/workspace-audit-2026-10-26/document-ui-supplement.json), [email worker race](D:/project/artifacts/workspace-audit-2026-10-26/mail-race-observation.json) and [report edge cases](D:/project/artifacts/workspace-audit-2026-10-26/report-edge-observations.json).

Voucher samples: [English](D:/project/artifacts/workspace-audit-2026-10-26/voucher-en.pdf), [Arabic](D:/project/artifacts/workspace-audit-2026-10-26/voucher-ar.pdf), [Polish](D:/project/artifacts/workspace-audit-2026-10-26/voucher-pl.pdf), [German](D:/project/artifacts/workspace-audit-2026-10-26/voucher-de.pdf), [long-content sample](D:/project/artifacts/workspace-audit-2026-10-26/voucher-long-content.pdf).
