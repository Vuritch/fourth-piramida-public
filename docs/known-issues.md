# Known issues and release limitations

## 28 October 2026 statement and packaging follow-up

The duplicate statement notice, inconsistent category preferences, invalid statement
links and statement-level lifecycle deduplication key have been replaced by one
transactional, permission-aware event notification builder in the forward migration
`20261028140000_statement_event_notifications`. The original statement assertion and
new four-role lifecycle, preference, access-revocation and historic-link tests pass
without weakening the original count. `scripts/integration-isolation.json` now has
**zero known-failure allowances**. Older exception results below are historical.

Source export now requires the deployment templates and Caddy configuration, includes
a file/hash manifest, and excludes private/generated content. Docker context checks
exclude artifacts, backups and nested local runtime templates while retaining required
public configuration. See [source packaging](source-packaging.md).

A bounded real-database warning backlog test covers 1,500 warnings, sustained simulated
arrivals and competing worker attempts with no duplicate warnings or financial postings.
The ordinary lane drained the old backlog; the existing scheduling order was retained.
This is not a multi-hour endurance run or an agreed production lateness/capacity SLO.

This working tree contains existing uncommitted work. The complete `release:check`
command still requires a clean, reviewed Git snapshot; individual local checks do not
certify the packaged deployment, external services or production environment. The
historical findings below are closed only by their relevant dated evidence, not by
this notification/package change. See the [28 October fix report](statement-notification-packaging-fixes-2026-10-28.md)
for the problem, change and example for each item.

## Historical Package A closure follow-up

Package A is complete as a qualified baseline on final source `175f9685651d70300017f72923f95852d151ea14`.
[Release image verification 39576253609](https://github.com/Vuritch/fourth-piramida/actions/runs/39576253609)
passed its full gate, four targeted jobs, history scan, image build/smoke and retained image upload.
The full API result was 631/632 with one exact statement-notification exception, zero cancelled
and zero skipped; the mail suite passed 14/14 without an exception. The coverage test run passed
218/218. Package B can start; its financial lifecycle changes have not been implemented by A.

At that historical checkpoint, the release runner accepted only the exact named statement-count assertion in the isolation
manifest. An additional assertion, crash, timeout, missing report, schema/migration failure or
cleanup failure blocks verification. The default whole-file allowance has been removed. The
mail suite's route-triggered worker race and timeout fixture are now controlled explicitly; the
mail file has no exception. The underlying delivery-audit/outcome design remains Package C work.
The separate legacy-browser advisory workflow retains its diagnostic status without weakening the
maintained browser gate. [Package A closure](release-evidence-2026-10-21-package-a-closure.md)
records the newer frozen source, executed remote evidence and remaining qualifications separately
from the earlier `c932901` baseline below.

## 20–21 October 2026 original local Package A baseline

This original baseline verified source `c932901` under the pinned Node `24.21.0` and pnpm `12.7.0` runtime. The checks below are historical evidence, not production certification or results for later edits. Its clean-commit gate and image digest are recorded in [the original Package A evidence](release-evidence-2026-10-21-package-a.md).

- Full API suite: 632 tests, 629 passed, 3 failed. The 606 tests that can share a migrated schema all passed. The 13 isolation-sensitive files each ran in a separate migrated `fp_test_*` schema; 11 of them passed. The remaining three failures are confined to the two release-gated files below and are not hidden by the release runner.
- Source packaging: `node scripts/check-source-packaging.mjs --tracked` passes with 1,190 source/configuration files. It now rejects untracked source files and tracked files importing untracked local modules; the four Team components are included in the source snapshot.
- Settings/localization: `pnpm test:settings-localization` passed 21/21. The former notification-toggle failure does not reproduce and its assertions were not weakened.
- Input/readiness/browser: `pnpm test:inputs` passed 88/88, including the readiness expansion and the six Booking-table cases after correcting the fixture summary contract. `pnpm test:partner-editing` passed 23/23 after moving the admin-confirmation version check to the current approval queue UI and adding the missing summary field to its fixture.
- Access/Team: `pnpm test:access` passed 3/3 policy units, 14/14 isolated PostgreSQL/HTTP checks and 9/9 browser checks.
- Wallet: `pnpm test:wallet` passed its migrations and full wallet integration suite after isolating the WAL-11 recovery fixture and asserting the actual `WalletError.code` for overpayment rejection. No financial behavior or production data was changed.
- Focused API units: the release coverage run passed 218/218, including the public headline-price units.
- Dependency audit: `pnpm audit --audit-level high` reported no known vulnerabilities.
- API fixture contract corrections: published product document-requirement replacement now exercises the current retire-in-place contract; the draft summary separates `draftCount` from `changesRequested`; product duplication includes the late-added gallery image; voucher output intentionally includes the room number while excluding internal notes, passport identity, settlement amounts and lead phone; historical Partner-workspace fixtures use one traveler so their recorded 100.00 balances remain reproducible.
- Full legacy Playwright suite: attempted on 21 October against a migrated browser schema. It did not complete within 30 minutes and reached about 80 of 203 cases with many stale UI expectations (for example, `e2e/access.spec.mjs` still expects role-template buttons that the current Partner Team screen no longer renders). It is retained as an advisory diagnostic, not as a release-gating signal. The maintained targeted browser fixtures and Wallet browser journey remain in the release gate.

### Fixed with evidence

| Item | Evidence | Follow-up |
| --- | --- | --- |
| Settings notification fixture | `pnpm test:settings-localization` passed 21/21 on 20 October with the existing assertions. | Keep the check in the release gate. |
| Readiness expansion | Full `pnpm test:inputs` passed 88/88 on 20 October; the expansion case passed unchanged. | Keep the check in the release gate. |
| Booking-table fixture contract | The fixture summary now includes `changesRequested`; all six previously timing-out Booking cases and the full 88-case input suite pass. | Keep the fixture contract aligned with the API. |
| Partner-editing confirmation | The obsolete Booking-table “Guests & documents” path was replaced by the approval queue. The test now drives `ApprovalQueueWorkspace`, keeps the displayed-version assertion, and passes 23/23. | Keep the confirmation-version check in the release gate. |
| Wallet recovery fixture | WAL-11 uses its own funded Partner; WAL-28/33 checks the error code rather than message text. The wallet suite passes. | Keep wallet integration and browser checks in CI. |
| Source snapshot | The packaging check detects untracked source and untracked local imports; Team imports are tracked. | Run on every release. |
| Dependency audit | The 20 October high-severity audit reports zero known vulnerabilities, superseding the 9 October advisory list. | Re-audit each release; do not treat the old list as current. |
| API isolation runner | The full API run executes the 13 order-sensitive files in separate migrated schemas; the shared 606-case run passed without needing shared mutable fixtures. | Keep `scripts/integration-isolation.json` aligned with the suite. |
| Booking/product fixtures | Amendment retirement, published document replacement, draft summary counts, duplicate gallery media and Partner-workspace historical balances now assert the current contracts and pass in isolation. | Re-check these contracts when the corresponding features change. |

### Historical release-gated API tests

The historical release runner recorded these assertions explicitly in `scripts/integration-isolation.json`.
`RELEASE_KNOWN_FAILURES=1` is set by the release gate; only an exact signature match is accepted.
Additional failures inside the same file and all infrastructure failures block the gate.

| File | Reproduced failure | Follow-up package |
| --- | --- | --- |
| `src/modules/finance/partner-statement.integration.test.ts` | Two Partner notifications are created for one statement issue: the legacy statement-event database trigger and the newer statement service both notify. The test expects one. | Reconcile the notification catalog before removing the gate. |

The mail file is no longer gated: route tests now own dispatcher scheduling, and C03 controls its
pending work explicitly. Its 14 assertions/tests pass without an allowance. The historical C03
and P2-04 failures remain in the retained logs; any future mail failure blocks the gate.

### Confirmed open and release-gating items

The historical, migration and production-environment findings below remain open unless a dated
report explicitly records evidence. The old local gate/image refer only to `c932901`; actual
GitHub runs and the newer immutable source are recorded in
[Package A closure](release-evidence-2026-10-21-package-a-closure.md). A reproducible qualified
baseline permits Package B implementation; production rehearsal and financial acceptance remain
separate later requirements.

## Earlier reports

14 October Partner editing implementation: API units passed 180/180, new isolated PostgreSQL/HTTP checks passed 21/21, and Partner editing component/browser checks passed 23/23. Forced build passed all four packages; lint and catalog checks passed (6,677 messages). Audit UI passed 13/13 and auth recovery passed 26/26. The broader selected API run passed 196/197, retaining the existing completion fixture failure described below; completion passed 1/1 in a fresh disposable schema. Existing input/browser checks passed 87/88 and settings/localization checks passed 19/20, retaining the same two documented browser fixture failures. These results do not close the earlier release findings. No application data, financial history, or applied migrations were changed.

14 October selective Farah UI integration: forced typecheck and build passed all four packages; lint and catalog checks passed (6,473 messages); API units passed 179/179; focused calendar/catalog/completion checks passed 7/7; Audit UI passed 13/13; auth recovery passed 26/26; 28 component browser scenarios passed behavior, overflow and automated accessibility checks. The broader selected API run passed 113/114: the existing completion test at line 117 fails after other suites accumulate Booking fixtures, and the saved pre-integration source reproduces that failure (107/108 without the new calendar suite). Both versions pass completion in a fresh isolated fixture. Input/browser regression tests passed 87/88, with the existing readiness expansion case failing; settings/localization browser tests passed 19/20, with the existing notification-toggle count assertion expecting 7 and receiving 14. Both browser failures were reproduced against the exact saved pre-integration source, and their assertions remain unchanged. These focused results do not close the earlier release findings below.

11 October Audit Center implementation verification: the shared-schema API run reported **468 passes and 5 failures**. Alongside the two localization failures described below, `booking-operational-completion.integration.test.ts:117` assumes its Booking appears in the first unfiltered Admin page, `latest-project-seed.integration.test.ts:68` requires an empty business schema, and `seed-tour-photos.integration.test.ts:27` assumes only its own missing covers exist. All five pass in fresh disposable fixtures without weakening their assertions. Final focused verification passed 165 backend checks, 14 Guide/Departure checks, 14 fresh localization/completion/seed checks, 63 browser checks and 5 Audit display checks. The full runner still needs fixture isolation; the earlier eight browser failures and historical/migration/security findings below remain open. Production build, type checks, lint and catalog checks passed for this implementation.

This register carries unresolved findings from the latest implementation reports as of 9 October 2026. It is not a fresh full-platform audit. Dated reports and raw evidence were archived outside the repository during documentation cleanup; their removal does not resolve these findings.

11 October settings/localization verification: both recorded localization tests pass together in a fresh disposable schema, and reproduce their two recorded failures when unrelated Booking fixtures accumulate published tours in the same schema. Assertions remain unchanged and both remain active. Fixture isolation in the full-suite runner still needs correction; focused passes do not resolve that runner issue. Existing Arabic/German/Polish saved catalogs also remain incomplete; new extraction, content packages and publishing checks do not generate or linguistically review their missing translations.

| Area | Recorded issue | Required follow-up |
| --- | --- | --- |
| Localization integration fixtures | Two full-suite failures: `localization-publishing.integration.test.ts:40` has a publishing assertion mismatch; `localization.integration.test.ts:66` receives activation HTTP 409 because accumulated fixture business content is incomplete. | Investigate fixture isolation and publication/activation expectations; keep both tests active. The previously observed Product/category counts depend on the fixture and are not current catalog counts. |
| Earlier browser baseline | Eight failures from the earlier full browser scope remain tracked. Later focused runs and the Delivery 4 114-case browser pass do not independently prove resolution of every earlier failure. | Reproduce each earlier failing case against current source and record its disposition without weakening assertions. |
| Historical Booking integrity | Seven historical `CANCELLED_WITH_ACTIVE_CAPACITY` Bookings were flagged in the retained read-only audit. | Review the original records and evidence before any separately authorized repair. A new demo schema does not repair the preserved historical schema. |
| Historical readiness | The earlier report recorded 378 readiness review candidates and one stale status; these are evidence-review candidates rather than proof that every row is corrupt. | Re-run read-only diagnostics in the relevant historical schema and review frozen evidence. Do not invent missing historic values. |
| Migration history | The old populated `public` schema has 19 recorded migration/checksum differences. F20 also records risk in an older populated-capacity migration. | Rehearse against a restored copy, compare actual schema/history and prepare a reviewed forward solution. Do not edit applied migrations or reset application data. |
| Dependency security | The 9 October pre-push audit reported eight advisories: three high, four moderate and one low, involving `source-map-js`, `sharp` and `next`. This is historical: the 20 October high-severity audit reported zero known vulnerabilities. | Re-audit each release; the zero-advisory result is not a production certification. |
| Release evidence | The 21 October local gate passed on clean commit `c932901` with 629/632 API tests (three failures in two explicitly gated files), and the image was built with digest `sha256:30e97455346beafa9b26639cad70f44f7206a91d5559785904fdbde0d7fd004a`. See [Package A release evidence](release-evidence-2026-10-21-package-a.md). | Run the same gate and image workflow on GitHub Actions, then confirm the remote artifact/image digests match. |

The 20 October isolated access check applied all 122 forward migrations through `20261020160000_staff_roles_and_assignments` without pending migrations or checksum differences. That result does not certify the preserved old schema or another deployment target.

Production still requires a tested backup and restore rehearsal, populated-schema migration validation, lock-order review, realistic performance checks, worker monitoring, and live SMTP and private storage validation. Physical-device, multi-browser, screen-reader and multi-instance verification require their own tests. Prepared PDF tickets currently use API-process memory. Multiple API replicas need shared temporary storage or routing to the preparing instance.

The confirmed language-only Guide policy and automatic completion with missing requirements are approved behavior, not unresolved bugs. See [Booking workflows](booking-workflows.md). Historical data and immutable financial records must not be silently repaired while addressing these issues.
