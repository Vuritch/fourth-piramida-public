# Booking workflows and approved business rules

## Tours, availability and languages

Admin configures published tours, service dates, departures, capacity, prices, Partner access and supported guest languages. A supported language can be booked before an individual guide is assigned. Guide schedules describe operational assignments for a Product, service date and departure; an empty assignment list does not close an otherwise available supported language.

Individual human Guide profiles, names, rosters, absences and per-Guide capacity are not required. Internal synthetic Guide records support compatibility; they must preserve booked coverage and scheduling validation. Tour capacity remains governed by the existing capacity architecture, separately from language scheduling.

Partner groups affect visibility and access. They do not grant prices or reserve capacity. Global Header Search remains available with role and company scoping.

## Confirmation and changes

The current simplified Booking flow collects lead traveler contact, Adult/Child/Infant counts and manually entered hotel pickup details. Hotel name is required for submission, confirmation and booking-detail saves. Room and documents follow the requirements below. Phone controls default to +48 and preserve saved international numbers. The frozen requirements govern readiness later. Individual identity fields and retired hotel-directory records remain historical compatibility data.

Pickup assignment is a separate operation from booking-detail saves. Admins with `pickups.edit` arrange pickup from the confirmed booking row before departure. Missing hotel, room or required documents warn without blocking pickup or satisfying those requirements. The popup edits only pickup time and public guest instructions; existing private notes remain stored. Partners see the saved arrangement in their booking row and details.

Confirmation freezes the commercial snapshot, service start, duration, service end, requirements and cancellation rules. Catalog edits do not silently reprice confirmed Bookings or replace their frozen timing or requirements.

Changes use the existing permitted operational-correction or amendment-review flow. A pending amendment does not replace the confirmed Booking or reserve its proposed capacity. Approval revalidates the proposed changes inside the transaction; rejection or withdrawal preserves the confirmed Booking. Material changes retain immutable commercial revision history and optimistic concurrency checks.

Partners may correct all normally editable fields while an initial Booking is `SUBMITTED`, legacy `UNDER_REVIEW` or `RESUBMITTED`, before the Tour Time Slot. Opening or closing the editor does not release its hold. Saving uses the current Booking version and a backend preview, updates the initial request to `RESUBMITTED`, notifies Admin and records the changes. A capacity-affecting save reallocates the hold in the same transaction; failure retains the previous Booking and its seats. Admin can confirm, reject or request changes directly after checking the latest version. There is no separate review-start step for initial bookings or amendments. Existing `UNDER_REVIEW` bookings remain actionable, and historical review events remain available in the audit history.

For a confirmed Booking with a pending amendment, the Partner editor opens the latest proposed values. Every further edit, including hotel, room and contact corrections, updates that pending proposal. The previous immutable proposal is closed as replaced and a new pending request is appended to history. The confirmed version, fields, seats and commercial history remain unchanged. An Admin decision against the replaced request fails; approval must use the latest request and its authoritative impact. Every Partner booking-detail change requires amendment approval, including hotel, room, contact, notes and tags. The display status becomes Awaiting review with Edited by partner; filters and counts exclude it from Confirmed until review. Partners cannot switch tours, but may propose date/time changes within the same tour. Document uploads notify Admin without reopening booking review.

A Partner may explicitly withdraw a pending amendment before departure, after confirmation in the UI. Withdrawal closes only the proposal, not the Booking, and notifies Admin. Confirmed seats and financial terms remain unchanged. This also handles reverting all requested changes to the confirmed values. Pending cancellation, completed/cancelled/no-show Bookings and departure deadlines retain their independent restrictions. Failed saves keep the user's typed values; conflict recovery reloads current data while retaining unsaved field changes for review.

Admin amendment-impact preview comes from the backend. It shows before/after passengers and departure, capacity impact, scheduled language availability, B2B prices, Expected FP Collection and document requirements. Approval rechecks material information under the applicable locks. A failed amendment, document or impact request must display a recoverable failure, rather than an empty successful result.

Non-timing amendments preserve the frozen service interval. An authorized timing change recalculates its interval through the backend. Permitted document operations remain available before departure during pending amendment review, subject to the independent cancellation and completion locks below.

## Cancellation and read-only Bookings

| Booking state | Admin and Partner behavior |
| --- | --- |
| Pending cancellation request | Booking edits, pickup changes, document changes/review, waivers and extra-service consumption changes are locked. The pending non-automatic request can be withdrawn with confirmation. Admin can still decide the cancellation through its review workflow. |
| Full cancellation approved | Ordinary booking-detail editing is closed. The Platform Admin owner may revise the fee/reason or restore all or selected cancelled guests with immutable history and compensating postings. Restoration targets Confirmed before the frozen tour end and Completed at/after it. |
| Cancellation rejected or withdrawn | Ordinary editing rules resume, including departure/completion deadlines, versions and amendment protections. |
| Partial cancellation approved | Canceled travelers and their released capacity remain recorded; the remaining active Booking follows its ordinary rules. |

These restrictions apply on the backend as well as in the UI. Concurrent cancellation decisions, withdrawal and saves serialize on the Booking; stale versions fail and require refresh. Booking editing restrictions do not rewrite the separate finance settlement workflow.

Cancellation fees follow the Booking's frozen policy and the existing late-decision workflow. Partial cancellation releases only eligible canceled capacity. No-show is retired; non-attendance uses cancellation. Partners may request cancellation after departure and Admin may cancel directly while the tour is active. Historical cancellation records and finance entries are preserved.

## Readiness and operational completion

Missing required hotel, room or documents produce `NOT_READY`, the exact missing items and an amber warning. Both Admin and Partner receive deduplicated operational notifications. An approved waiver has its own reason and audit; traveler-specific waivers do not transfer to changed travelers.

Booking lists calculate the current missing items for the authorized visible page on every read, using the booking's frozen requirements, approved documents and applicable waivers. Pending background evaluation does not hide these items behind a verification label. Reading this summary never runs deadline processing, changes a booking or sends notifications. Missing original policy evidence retains an explicit Admin-review state. The details panel lists only outstanding items, their Tour Time Slot deadline and permitted actions; completed requirements hide the panel. Admin waivers stay collapsed until opened. A failed read has a separate reload action, rather than asking users to trigger background processing.

At the frozen scheduled service end, an otherwise eligible Booking automatically becomes `COMPLETED` even if required information remains missing. It retains `NOT_READY`, the unresolved requirements and warnings. Before completion, missing unwaived required documents trigger automatic full cancellation at departure with the frozen cancellation policy and released capacity. Initial unconfirmed requests incur no automatic fee; hotel or room gaps alone do not trigger cancellation.

Cancelled Bookings remain excluded from automatic completion. Operational completion does not settle money, post the ledger or release confirmed capacity. Readiness evaluation failures remain visible and retryable; they must not be reported as successfully verified requirements.

## Extra services and price detail

Passenger-priced extras support separate USD adult, child and infant rates. Partners choose participant counts per age, starting at zero for a new selection. Counts cannot exceed the booking party or include ineligible ages. Zero selections can be saved in a draft but must be completed or removed before submission. Fixed per-booking and per-unit services keep one price. Partner overrides fall back to the corresponding global age price.

Archive removes an extra from new selections and partner/public catalog information while preserving accepted booking details and price history. Restore makes it available again. Non-partner-selectable extras are omitted from partner/public information as well as booking choices.

Partial cancellations ask which age quantities of unconsumed passenger extras belong to the canceled guests when that cannot be inferred. The reviewed selection is frozen with the cancellation, allocated using accepted age rates, and deducted from the remaining participants. Delivered extras remain protected. Legacy uniform-price selections retain their prior all-eligible behavior until explicitly edited; accepted snapshots are never migrated or repriced.

Extra services appear below Travelers Breakdown in Booking details. The final receipt-style summary uses authoritative saved commercial values and shows tour charges, selected extras and the total without recalculating accepted prices in the frontend. Catalog changes do not reprice accepted extras.

The supported charging models are passenger-based, fixed per Booking and per unit. Unconsumed extras follow the existing Tour cancellation policy. Partial cancellation removes eligible passenger charges only; fixed per-Booking and per-unit charges remain unless separately amended. Consumption records and commercial history remain protected.

Expected FP Collection is a requested customer collection, not cash received or Partner debt. Actual collections, conversions, completion and financial settlement are separate facts. See [Booking settlement](booking-settlement.md), [payment terms](payment-terms.md) and [the operational runbook](operations-runbook.md).

## Booking workflow update — 23 October 2026

One Notes section combines typed notes and selected tags, visible to Admin and Partner. Documents appear directly below Extra services. Selecting a file transparently saves the working draft before attaching it. Required documents should be uploaded at least 12 hours before the Tour Time Slot; missing requirements trigger a warning at that boundary. Required documents still missing when the Tour Time Slot starts cause automatic cancellation under the enabled booking policy, with its applicable fees. There is no Upload later toggle; bookings can still be submitted with outstanding documents, and existing drafts remain resumable. Uploads remain available before the approved Tour Time Slot during initial/amendment review, subject to cancellation locks.

At twelve hours before the approved departure, Admin and Partner receive a deduplicated warning listing exact missing items. Uploads close at departure. Previously confirmed commitments awaiting amendment review remain subject to departure cancellation using the last approved departure and requirements. Delayed workers cancel before completing; pending cancellation requests are superseded without duplicate fees, and financial posting failures remain retryable. Requirement labels identify specific missing items and disappear when complete.

Admin cancellation revisions require a case, expected booking version, unique request ID and reason. Original request terms and prior decision evidence are preserved in immutable revision records. The owner can restore individual cancelled guest slots, including guests from earlier partial cancellations after reopening the closing cancellation. Restoration uses accepted tour/extra prices, reverses the applicable fees, revalidates capacity and prepaid funding, and closes pending amendments. After departure missing required documents need explicit owner waivers. After tour end, restoration targets Completed and requires separate financial settlement/review. The owner may also correct Completed to Cancelled after reviewing the cancellation fee and financial impact. Closed-booking detail fields remain read-only.

Partners may request all or selected cancelled guests before the frozen departure. Requests do not reserve capacity or change the booking until the owner approves the exact reviewed selection. Partners may withdraw; owners may reject. Pending requests expire at departure and cannot be approved afterward, even if a worker is delayed. An owner can explicitly start a separate audited correction. Review requests in Approval Queue → Restoration requests; manage corrections from the Bookings row or details. See [the manual test guide](manual-booking-status-restoration.md).

Uploaded tour documents, including previously removed files, are scheduled for physical deletion at midnight Cairo time on the 7th of the month after completion or full cancellation; storage failures retry. Existing databases retain their saved due timestamps. History, minimal document metadata and financial attachments remain. Fee edits do not restart retention. Restoration clears unclaimed cleanup; claimed/deleted files must be replaced or waived. Existing upcoming tours use the cancellation rules from activation; already-departed tours are not retroactively cancelled. Existing closed Bookings are eligible for cleanup. Inactive draft-document expiry is optional and off by default; see [document storage](document-storage.md).
