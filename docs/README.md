# Documentation

These guides describe the current implementation and approved business rules. Keep them aligned with code when behavior changes. Dated audits, superseded plans, logs and screenshots belong in external review archives or ignored generated output, rather than the source documentation.

| Guide | Purpose |
| --- | --- |
| [Staff accounts and roles](staff-access.md) | Team management, permissions, temporary access and booking assignments. |
| [Booking workflows](booking-workflows.md) | Language scheduling, amendments, readiness, cancellation locks, extras and completion. |
| [Testing](testing.md) | Isolated test setup, regression coverage and the release gate. |
| [Known issues](known-issues.md) | Unresolved test, historical data, migration and security concerns. |
| [Package A closure](release-evidence-2026-10-21-package-a-closure.md) | Historical frozen source, qualified test exception, remote verification and handoff to Package B. |
| [Source review packages](source-packaging.md) | Complete source ZIPs, required deployment templates and exclusions for private/generated files. |
| [Full audit implementation plan](audit-verification-and-fix-plan-2026-10-20.md) | Findings, ordered work packages A–L, acceptance checks and user-visible results. |
| [Live bookings implementation plan](live-bookings-implementation-plan.md) | Design and acceptance criteria for Admin/Partner live updates; local implementation is partially verified. |
| [Live bookings implementation review](live-bookings-review.md) | Startup/text repairs, executed regression checks and remaining functional/performance acceptance work. |
| [Package A original baseline](release-evidence-2026-10-21-package-a.md) | Historical local gate and image evidence before the closure fixes. |
| [Operations runbook](operations-runbook.md) | Workers, integrity checks, migrations, backups and recovery. |
| [Local dataset](latest-project-demo-data.md) | Current fictional tours, photos and Booking fixtures. |
| [Booking settlement](booking-settlement.md) | B2B entitlement, actual collections and immutable postings. |
| [Payment terms](payment-terms.md) | Dated terms, due dates and allocation. |
| [Reports](reports.md) | Reporting periods, scope and per-currency amounts. |
| [Document storage](document-storage.md) | Private uploads, validation and authorization. |
| [Passenger details](passenger-details.md) | Historical identity compatibility and privacy protection. |
| [PDFs and notifications](pdf-notifications-guide.md) | Vouchers, statements, download preparation and live inbox updates. |
| [Partner live chat](partner-live-chat.md) | Shared company conversations, staff permissions, files, live delivery, and verification. |
| [Partner groups](partner-groups-admin-guide.md) | Membership and effective tour access. |
| [Localization](localization.md) | Language administration, translations and RTL. |
| [Global search](search.md) | Header search, supported results and role scoping. |
| [Performance operations](performance-operations.md) | Pool budgeting, isolated benchmarks and projection reconciliation. |
| [Generated-file cleanup](project-cleanup.md) | Safe cache cleanup and artifact handling. |

Repository setup is in [the root README](../README.md). See [contributing](../CONTRIBUTING.md), [security](../SECURITY.md) and [deployment](../deploy/README.md) for their respective policies. Agent instructions in `apps/web/AGENTS.md` and `apps/web/CLAUDE.md` remain development instructions.
