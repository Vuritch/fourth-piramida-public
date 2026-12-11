# Admin and Partner workspace fixes — 26 October 2026

All twelve findings from the [workspace audit](D:/project/docs/workspace-access-notifications-documents-reports-audit-2026-10-26.md) have been addressed and their relevant regressions passed. The review-start workflow was restored inside the existing approval panel. No separate page was added.

Finance/payment business workflows were excluded. These changes cover permissions, nonfinancial approvals, notifications, documents/vouchers and operational report presentation/export. Existing unrelated work was preserved. No deployment or live email was sent.

## What was wrong and what changed

### A01 — An authorized approver could not confirm a booking

**Before:** A Platform Staff role with booking approval permission opened Approvals but received a forbidden document request. The page requires that request to succeed before enabling confirmation, so the role could not finish its task.

**Changed:** Platform approvers and document reviewers can read the document checklist and rule context required for their decision. Upload, removal, document review and binary file download retain their separate permissions. This does not add those editing powers to the approval role. Document upload/review controls and unauthorized download links are hidden for a role without those capabilities; the API continues rejecting forged mutations.

**Verified:** A real signed-in staff user with the minimal approver role starts review and completes confirmation. The same session receives 403 for document upload/review attempts. Read-only document displays do not expose upload inputs or a review-reason form. Existing assignment/company access tests still pass.

### A02 — The report called every booking “confirmed”

**Before:** The Confirmed Bookings card summed all approval states, including drafts, rejected requests and withdrawals. Eight total bookings appeared as eight confirmed bookings, although only three had a confirmed approval state and two remained active.

**Changed:** The card is now **All bookings**, matching the actual all-state count. The explanation states that all booking states within the selected service dates are included and cancellation/readiness are shown separately. Passenger copy describes the current stored party counts. This avoids silently redefining historical confirmation.

**Verified:** The mixed-state fixture displays eight All bookings and reconciles to the scoped API/database result. Existing product rankings retain their non-draft booking basis; they are a separate metric from the all-state headline.

### A03 — Cancellation and missing-requirement states disappeared in reports/CSV

**Before:** A fully cancelled booking was indistinguishable from an active confirmed booking because the report grouped only approval and completion. Partial guest cancellation and readiness were also absent from the dimensions.

**Changed:** Each report row includes approval, completion, exception, readiness and cancellation status. Cancellation distinguishes NONE, PARTIAL and FULL. Partial cancellation is derived from outstanding cancelled guests, including free/waived cancellations, and accounts for guests restored later. It is not inferred from a monetary amount. The UI shows the relevant badges.

CSV retains its original first six columns and appends `exception_status`, `readiness_status` and `cancellation_status`. Applied date/company filters and generation time are included as filter/metadata records. Non-booking rows are padded to the same column count. No payment calculation changed.

**Verified:** A new integration test covers more than 500 bookings, a full cancellation, no-show, a free partial cancellation, restoration of cancelled guests, completed-with-missing-readiness, date boundaries and assigned staff. All counts survive batching and tenant/assignment restrictions. UI/export tests confirm the new dimensions.

### A04 — Staff were offered an export they could not use

**Before:** Report-view-only staff saw an enabled Export CSV link that returned 403.

**Changed:** The export action requires the matching export capability in the UI. Backend enforcement remains in place.

**Verified:** View-only staff can read the report without an export link, and direct export attempts are denied. An authorized assigned-scope export succeeds and contains only the assigned booking, with restricted financial fields absent. Owner export succeeds.

### A05 — A recovered notification feed kept an old error

**Before:** A temporary failure stayed visible after a later successful category change or refresh loaded the notifications.

**Changed:** Feed, preference and action failures have separate state. A successful feed request clears its own error and failure backoff without erasing an unrelated preference/action failure. There are explicit **Retry notifications** and **Retry preferences** controls. Dismiss remains available.

**Verified:** Both an outage and malformed successful feed response recover through category change or retry. The records appear and the stale feed error disappears. Live read/archive synchronization, reconnect, deep links and polling fallback also pass.

### A06 — Blank passenger selection was saved as Adult 1

**Before:** Numeric coercion converted an empty `x-passenger-ordinal` header to zero, attaching the file to the first passenger.

**Changed:** A supplied ordinal must be a nonblank string of digits within the allowed integer range. Empty/whitespace, negative, decimal, NaN and excessive values are rejected before storage. The error says to choose a valid passenger. Invalid file names and document requirement codes also receive specific messages.

**Verified:** Admin and authorized Partner Staff requests reject all those invalid forms. Valid ordinal zero still uploads correctly. Download byte checks, duplicate prevention, review rejection/replacement, stale review protection and retention checks pass.

### A07 — Unexpected response data could crash an entire workspace

**Before:** A malformed HTTP 200 report/feed payload could be stored in component state and fail during rendering, replacing the workspace with the global error page.

**Changed:** Report, notification feed and preference data are checked before entering UI state. Invalid nested values produce a local message and retry action. Report filters/navigation stay available. The notification dropdown uses the feed guard too, preserving cached records and retry backoff when a response is invalid.

**Verified:** Empty/malformed successful responses and invalid nested types are rejected in unit tests. Signed-in browser tests keep the report date controls available, recover the report and recover the notification inbox without a full page reload.

### A08 — Notification timestamps were difficult to read

**Before:** Reduced-opacity timestamp text measured about 3.07:1 contrast at normal text size.

**Changed:** Absolute timestamps use a stronger foreground treatment.

**Verified:** Automated contrast checks over the notification workspace pass in light and dark themes, with notification records present.

### A09 — Review-start actions removed by product decision

**Before:** Backend review transitions and badges existed, but no visible action invoked them.

**Changed:** The initial restoration of **Start review** and **Start amendment review** was superseded by the Admin's request to remove this step. Both buttons, their frontend request handler, the proxy route, backend route and service operation are removed. Admins confirm, reject or request changes directly. Amendment history no longer exposes a review-start flag.

**Verification:** Regression tests now cover direct confirmation and amendment decisions, retired endpoint access, unchanged booking/capacity before a decision, and compatibility with existing UNDER_REVIEW bookings. Historical audit records remain preserved.

### A10 — Arabic booking details clipped on small screens

**Before:** Long valid guest/company strings and assignment labels exceeded their containers at 320px in RTL layouts.

**Changed:** Metadata chips can shrink and wrap, including long unbroken strings. Assignment rows constrain their content and keep checkboxes from shrinking. Accommodation headings and controls wrap rather than squeezing the heading into a tiny width.

**Verified:** Admin and Partner Arabic booking/readiness/document views fit at 320px in both light and dark themes. Keyboard navigation and the existing team RTL/mobile checks pass.

### A11 — A delayed mail worker could corrupt a newer delivery result

**Before:** The revoked-access branch updated the mail row by ID without verifying that the worker still owned that delivery attempt. A delayed first worker could overwrite a successfully completed second attempt with EXPIRED.

**Changed:** The branch updates only a row still SENDING with the worker's claimed attempt number. Expiry, sent and failure counters reflect actual guarded transitions. Existing security-expiry and superseded-voucher branches also count successful expiry transitions accurately. A stale worker cannot report ownership of a result it did not commit.

**Verified:** The controlled lease-race regression leaves the second attempt SENT, preserves its sent timestamp, performs one synthetic send and records no expiry from the stale worker. Existing mail retry, audit rollback, concurrent claims, token expiry, bulk retry and shutdown/drain tests pass. The race test is registered for its own disposable schema so another suite's queued mail cannot interfere.

### A12 — A saved upload looked like a failed upload after refresh

**Before:** A successful upload followed by a failed document read could display only a read/upload error. A live booking update also briefly removed the document panel, discarding its saved-operation state and replacing the clearer message.

**Changed:** Mutation success is preserved separately from resource-refresh failure. After saving, a failed refresh says **“Change saved. Reload document details before continuing.”** and uses a saved-change notification rather than Upload Error. Refreshing the same booking's context keeps the document panel mounted, so a live update cannot discard that state. Switching to a different booking still waits for its own context.

**Verified:** The original post-save read-failure test now passes. Reload clears the error and the database contains exactly one file; it does not submit the upload again. The same preservation applies to saved removals and reviews.

## Additional improvements completed

- **Clearer date validation:** Reversed report dates say the end date must be on or after the start date, rather than reporting only the maximum range length.
- **Role identity:** The sidebar identifies the actual staff role instead of labelling every user as Admin. Portal branding remains intact.
- **Translations:** Added Arabic, Polish and German copy for the touched validation/retry/review/report controls, Required Documents, Travelers & Pickup and pickup labels. Voucher age units are localized as well.
- **Voucher downloads:** The booking action menu now opens the existing language-aware prepared-download dialog, with document permission enforcement. Invalid preparation replies remain retryable, and the selected locale/attachment flow works with browser downloads and download managers. No new page was introduced.
- **Long voucher layout:** Long-content vouchers use more compact spacing. The stress sample decreased from three pages to two without reducing the instruction font size or dropping content. All 18 travelers and all 80 repeated instruction sentences remain present.
- **Maintained tests:** Updated original document/notification/history tests to current controls and history defaults. Added maintained response-shape, permission, report-state, worker-race and signed-in workspace regression coverage. Browser alerts are scoped to the application workspace rather than Next's route-announcement element.

## Verification

| Check | Final result |
| --- | --- |
| API type checking/build | Passed |
| Web production build | Passed |
| Project lint | Passed |
| Selected unit tests, including response guards | 29/29 records passed |
| Fresh-schema integration run | 100/100 records passed: 85 shared + 1 isolated mail race + 14 isolated mail remediation; zero skipped |
| Team/access/authentication/status/search component/browser checks | 63/63 passed |
| Signed-in Chromium end-to-end run | 48/48 passed; zero skipped/flaky |
| Additional API scope/voucher probes | 6/6 observational records completed with corrected expectations |
| Additional report boundary/export/CSV probes | 5/5 passed |
| Additional document HTTP probes | 4/4 passed, including Admin/Partner invalid inputs and valid ordinal zero |
| PDF inspection | Four normal language samples and both long-content pages visually inspected; extracted text confirmed all long-sample content |

Counts include parent/nested records and some overlapping coverage; they should not be added as unique business scenarios. Initial development runs exposed the remaining panel remount problem and retired download entry points; those were corrected and the full 48-case browser suite rerun successfully against the final production build.

Evidence is retained in [the fixes artifact folder](D:/project/artifacts/workspace-fixes-2026-10-26). Start with `browser-final-report.json`, `integration-final.log`, `unit-final.log`, `components.log`, `document-edges-final.log`, `pdf-verification.json` and `evidence-index.json`.

## Delivery and boundaries

Changes are local and reviewable; no deployment, data migration or new page is required. Existing application records were not modified by the regression fixtures. Cleanup removed the owned fixes schema containing 1,248 accumulated synthetic bookings and 21 registered local upload files. The named fixes/service schemas were absent afterward. A final enforced read-only inspection still found the original 29 users, 63 bookings and seven documents, with no invalid staff role configurations or cross-company Partner Staff assignments. Cleanup evidence is retained separately.

There are no remaining failed checks for the twelve audited findings in this tested configuration. Real SMTP inbox delivery/bounces, production cloud-storage credentials/scanner deployment and physical-device/browser combinations were not newly certified by these local tests. Finance/payment workflows remain outside this work.
