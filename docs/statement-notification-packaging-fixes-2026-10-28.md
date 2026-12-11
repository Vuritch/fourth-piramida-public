# Statement notifications, packaging and regression fixes — 28 October 2026

This report records fixes to the confirmed findings in the independent source review
supplied as `REPORT.md`, plus problems found while verifying those fixes. Work and
database testing were local. No deployment or external notification delivery was
performed. The existing working tree contains other changes from earlier tasks; this
report describes this follow-up, not every difference from Git HEAD.

## 1. Duplicate statement notifications

**Problem:** Issuing a statement ran both a database notification trigger and a second
notification builder in the statement service. Their source keys differed, so the
database uniqueness rule could not recognize the two cards as duplicates.

**Fix:** The saved statement event now owns notification creation transactionally.
The second application producer was removed. The new forward migration replaces the
trigger rather than changing an already-applied migration. Staff fanout does not run
a second time for this event type.

**Example:** Admin issues one statement. Each intended Partner recipient gets one
card. Retrying the same event does not create another card.

## 2. Inconsistent preferences and staff eligibility

**Problem:** The old producers used different preference/access filters. An owner
could receive a notice despite disabling the category. Staff delivery could depend
on an owner's notice instead of each staff member's own preferences and permissions.

**Fix:** Each recipient is selected independently. Category preferences, statement
permission, company membership/status and current account/access validity are checked.
Staff require company-wide scope, verified access and no pending password-reset
restriction. Suspended, expired, archived and unpermitted access is excluded. The
event actor does not receive their own action notice. Inbox reads and statement
endpoints continue enforcing current permissions after a notice was created.

**Example:** A Partner Admin mutes statement notices, but an opted-in Partner staff
member with `statements.view` still receives the issue notice. Another company's
staff receives nothing. If access is later revoked, an old card grants no access.

## 3. Missing later lifecycle notices

**Problem:** The old application producer reused the statement ID as the source key
for different lifecycle events. A resolution could conflict with the earlier issue
notice and be silently skipped.

**Fix:** The stable statement-event ID identifies each notice. Issue, dispute,
resolution and acceptance are distinct events; only a retry of the same event is
deduplicated.

**Example:** Partner staff receives an issue notice and, after a dispute is resolved,
a separate resolution notice. The earlier card no longer suppresses the later one.

## 4. Incorrect statement links, including old notices

**Problem:** Older notices pointed at `/partner/finance/statements/ID` or
`/platform/finance/statements/ID`, while the frontend uses existing statement
workspaces with a `statementId` query parameter.

**Fix:** New notices and server-resolved legacy notices use the supported destinations.
The shared frontend link helper also normalizes recognized legacy statement paths
while preserving its URL safety checks. The statement workspace already supports
selecting the query's statement; no extra page was added.

**Example:** A Partner opens an older issue card and lands at
`/partner/statements?statementId=ID`. Platform users land at `/statements?...`.

The role/action matrix is maintained in [PDFs and notifications](pdf-notifications-guide.md).

## 5. Historic duplicate cards and financial history

**Problem:** Stopping new duplicates would leave old duplicate cards and bad links.
Deleting history or rewriting statement data would be inappropriate.

**Fix:** The migration corrects recognized historic notice links/capabilities for
matching recipients. It archives an old application card only when a canonical event
card for the same recipient, action and exact creation timestamp proves duplication.
It preserves the original row, message and read state. Ambiguous old rows are retained.
Statement lines, statement events, ledger history and money records are unchanged.

**Example:** A demonstrable duplicate leaves the active inbox but remains in archive.
Its original read date remains available. The issued statement's figures do not change.

Read-only before/after checks of ten local financial tables found identical counts and
content hashes. The local financial integrity check also reports zero projection or
statement mismatches. Fictional finance test activity occurred only in disposable
test schemas.

## 6. Source ZIP and Docker exclusions

**Problem:** The supplied review ZIP omitted required deployment configuration, while
the original packaging approach could include audit artifacts and generated output.
The required files were already present in the current working tree; their absence
from that ZIP did not prove they were missing from this repository. Docker's broad
environment-template exceptions also allowed nested `.local`/artifact example files
to re-enter an otherwise excluded context.

**Fix:** A maintained source exporter now requires the Caddyfile, Compose/Dockerfile,
public environment templates and core source configuration. It excludes private
runtime data, dependencies, generated builds, backups and artifacts by path. Each
included file has a size and SHA-256 in the ZIP manifest. Unsafe paths/symlinks and
oversized packages are rejected, and existing ZIP files are never overwritten.
Docker exclusions explicitly remove artifacts, backup formats, logs and build-state
files. Environment-template exceptions are restricted to intended public locations.
Pre-delivery review caught and corrected an overly broad dotenv filename filter in
the new exporter: legitimate `env.ts` modules remain included. The exporter also
checks local import completeness and refuses an archive that excludes an imported
source module. A regression test covers that refusal. The earlier diagnostic ZIP
was retained as superseded evidence and is not the delivered archive.

**Example:** A reviewer receives deployment templates and application source, without
the local database dump or old diagnostic folder. Docker still receives the real
`guide-assignments/coverage` route; a broad `coverage` exclusion does not remove it.

The exporter includes the current working tree and does not include `.git` history.
Omitting `.git` from a review ZIP is normal. It does not make that ZIP a clean Git
release snapshot. Path filtering cannot certify the absence of a confidential value
hard-coded inside otherwise legitimate source. See [source packaging](source-packaging.md).

## 7. Deployment instructions and template validation

**Problem:** API/worker template headers incorrectly directed operators to put their
settings in the Compose environment file. The deployment guide also described a
GitHub release workflow that has since been removed.

**Fix:** Each template names its correct service file: `.env.api`, `.env.worker`,
`.env.web`, or `.env.migrate`. Compose interpolation stays separate. The guide now
describes the current local release checks and distinguishes historic image artifacts
from a new tested release. A maintained test validates Compose using temporary copies
of the sanitized templates, without starting any service.

**Example:** An operator copies the API template to `.env.api`, rather than putting
backend secrets into the wrong shared configuration file. The web template explicitly
excludes backend secrets.

## 8. Concurrent test schemas

**Problem:** Schema names based only on the current millisecond could collide between
parallel test invocations. PostgreSQL also truncates identifiers longer than 63
characters. Separately committing schema creation and its ownership marker left a
window in which cleanup/reuse could not establish ownership reliably.

**Fix:** Names now contain a bounded prefix, timestamp and random suffix within the
identifier limit. Creation and ownership marking commit atomically. Competing creates
return one owner. Ordinary tests refuse an existing schema; explicit prepare-only
release setup can reuse a marked test schema. Cleanup remains restricted to owned
`fp_test_*` schemas. The commercial FX test, which changes global currency settings,
now runs in its own migrated test schema.

**Example:** Two local test commands started simultaneously use different owned
schemas. Two creators deliberately racing for one name produce exactly one owner;
neither command can treat application data as a test fixture.

## 9. Demo-data setup regressions

**Problem:** Sample-data scripts still expected raw filesystem `ENOENT` after document
storage had introduced a typed missing-file error. One showcase path could continue
after another storage failure and create a receipt record without its file. Two
sample-data flows also requested cancellations without the booking version now
required for stale-request protection.

**Fix:** Missing fictional receipt bytes are created only for the recognized
`DocumentStorageNotFoundError`. Other storage failures propagate before the dependent
receipt insert. Both sample cancellation flows pass the freshly read booking version.

**Example:** A fresh local demo creates a usable sample PDF receipt. A storage outage
does not become a phantom successful receipt. Sample cancellation follows the same
version checks as a real booking action.

These scripts were verified against disposable schemas only. They were not run to
add or replace records in the user's existing demo database.

## 10. Maintained regression tests aligned with approved rules

The broader suite exposed tests that still expected retired behavior. Their intended
protections were retained or strengthened:

- Hotel: missing hotel is rejected without reserving wallet funds or confirming;
  a valid hotel permits the original wallet/capacity checks. A missing room still
  allows confirmation, as currently specified.
- Partner edits: a direct confirmed edit is rejected; a request leaves the current
  booking unchanged until Admin approves the reviewed impact. The audit/history
  assertions remain active.
- Cancellation restoration: the synthetic late booking's time now matches its tour
  schedule, eliminating a time-of-day-dependent 09:00 cutoff failure. The same guest,
  entitlement, policy fee and revised fee assertions remain.
- Messages: the post-start edit test expects the current “Tour Time Slot” error.
- Collections: fixtures include actual start/end times, a traveler and hotel/room.
  The four settlement cases and refund/replay/receipt privacy checks remain active.
  Retired no-show actions/rules are explicitly rejected; non-attendance uses the
  supported cancellation flow with the original charge/refund amounts.
- Demo reruns: tests continue checking preservation of user edits, frozen snapshots,
  read state and balances, while expecting cancellation rather than a new NO_SHOW.

The original duplicate-statement assertion passes unchanged. Its former exact
known-failure allowance was removed; no replacement failure allowance was added.

## 11. Deadline fairness: measured verification, no speculative reorder

**Concern:** The fast deadline lane prefers newly due work, which could defer older
rows if considered alone. The separate ordinary lane processes older work first.

**Verification:** A real-database test creates 1,000 older warning bookings, adds 50
newly due bookings on each of eight simulated 15-second ticks, and runs the ordinary
lane every fourth tick. The ordinary lane processes 500 old bookings on tick four
and the remaining 500 on tick eight. Another 100 bookings exercise competing workers
and durable recovery. The final assertions require 1,500 warning events, no duplicate
warnings, no due recovery/attention backlog and no financial postings.

The first broad run exposed the difference between a successful eventual result and
assuming every competing serializable worker attempt succeeds immediately. The test
now verifies the existing durable retry path as well: known aggregate recovery
responses must be followed by successful recovery within the simulated retry window.
It does not silently ignore an unprocessed booking or waive final invariants.

**Example:** While newer warnings use the fast lane, older warnings still drain
through the ordinary lane. If competing attempts defer work, that booking is retried
and warned once. Scheduling order was retained because this bounded workload did not
demonstrate starvation. This is not a multi-hour endurance run, a throughput benchmark,
or proof of a production maximum-lateness SLO.

## Verification record

The final complete maintained API run exited successfully under Node 24.21.0. It
executed the shared group and all 21 isolated files in separately owned migrated
schemas. All 134 migrations applied to the fresh fixtures. No test was skipped or
accepted through a known-failure allowance.

| Check | Final outcome |
| --- | --- |
| Complete maintained API unit/integration suite | **814/814 passed**, zero failed/cancelled/skipped; 756 shared plus 58 isolated test records |
| Maintained browser regressions: operational inputs/notification links, catalog recovery and search | **53/53 passed** |
| Strict test-result policy, source exporter and schema concurrency | **26/26 passed** after the import-completeness check |
| Sanitized Compose configuration and Docker exclusion fixture | **2/2 passed** |
| Navigation compatibility and unsafe URL rejection units | **2/2 passed** |
| Statement lifecycle/access/history coverage | Six new tests plus the original assertion passed; included in the API total |
| Deadline backlog and competing workers | 1,500 warnings, zero duplicates, zero financial postings; one competing lane needed recovery and no due recovery/attention work remained |
| Production build | Five packages passed |
| Type checks | Five packages passed; API checked again after the final test change |
| Lint and translation/catalog checks | Passed |
| Source preflight | Passed; required configuration included and genuine routes retained |
| Local API readiness | HTTP 200 |
| Original local financial records | Ten table hashes/counts unchanged; zero financial-integrity mismatches |

These counts describe their stated suites; overlapping focused runs are not added to
the API total. The browser fixture run is not the entire legacy end-to-end suite or
physical-device testing.

The exported source ZIP includes a per-source-file SHA-256 manifest. A separate
.NET ZipArchive/SHA-256 verifier checks every decompressed source file, required
deployment files and excluded private/generated paths. The archive checksum and
verification result are retained separately so the ZIP never needs to contain its
own checksum.

Raw local evidence is retained under the ignored
`artifacts/statement-release-fixes-2026-10-28/` directory, including failed diagnostic
attempts, the passing complete rerun, `verification-summary.json`, source ZIP
verification and financial preservation checks. Earlier failed attempts remain
visible and are superseded only by the relevant successful reruns.

## Release qualifications

The notification migration was applied locally. All new migration work is forward-only.
The live development stack uses the pinned runtime and remains local. No production
services, real outbound email, remote private storage or external alerts were tested
by this change.

The full `release:check` entry point deliberately stopped at its clean-Git requirement:
this checkout contains existing uncommitted work. No commit was created merely to
bypass that safeguard. Individual build/test/package checks do not constitute a clean
release image or a deployment certification.

Existing dependency deprecation warnings remain visible in the retained logs. Passing
the current pinned runtime does not certify future driver upgrades. A multi-hour
endurance test and actual deployment/external-service verification remain separate.

The independent review's expected-versus-actual collection discussion was a policy
question, not permission to invent cash receipts. This work does not automatically
convert an expected collection into an actual payment or change financial policy.
