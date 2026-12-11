# Package A closure — 21 October 2026

Status: complete as a qualified release baseline on final handoff source `175f968`.
All six remote workflow jobs passed, including the retained image. Package B is ready to start.

## Verified current branch handoff

While finalizing the evidence, `Omar` gained a separate committed UI change,
`175f9685651d70300017f72923f95852d151ea14` (`fix: always show pagination on admin partners`).
It makes the shared Partner pager visible on a single-page directory, removes the unused
localization string and adds one browser regression. It does not change Wallet production code,
financial history or migrations. That commit is preserved, pushed and verified for the final
Package B handoff.

[Current-source release verification 39576253609](https://github.com/Vuritch/fourth-piramida/actions/runs/39576253609)
passed every required check and retained a new image for this exact commit. The `b4bc3f2` results
below remain evidence for their recorded source and are not relabeled as results for this change.

| Current-source job | Result |
| --- | --- |
| Full release gate, including history scan | Passed |
| Targeted access | Passed |
| Targeted Wallet integration | Passed |
| Targeted Wallet browser | Passed |
| Targeted browser fixtures | Passed |
| Image build, runtime smoke and retained artifact | Passed |

The current targeted browser job passed Inputs 89/89 (including the new single-page Partner
pager case), Settings/localization 21/21, Partner editing 23/23, Auth recovery 26/26, Audit page
13/13 and Catalog recovery 6/6. Access and both Wallet jobs passed independently. The runtime,
lockfile, configuration templates, Dockerfile and migration set are unchanged from the `b4bc3f2`
tables below; the current commit has its own workflow and image identity.

The current full gate also passed on a clean checkout with Node `24.21.0`, pnpm `12.7.0`
and 122 forward migrations. Its verified API sum is 631 passed / 632 total, one exact statement
assertion exception, zero cancelled and zero skipped; mail integration passed 14/14 without
an exception. The coverage test run passed 218/218. Build, typecheck, lint, i18n, source packaging,
API contract audit (422 Express / 323 Next routes, zero unresolved mounts) and the high-severity
dependency audit passed. The history scan covered 22 commits with no remaining findings after
the same two exact reviewed demo-string exceptions.

| Final handoff image | Recorded value |
| --- | --- |
| Tag / source revision | `fourth-piramida:175f9685651d70300017f72923f95852d151ea14` |
| Docker-reported image ID | `sha256:6f34bbd684b9130aa5cdc88a1201d603223e4b40ca619b1e69c2326fe2714780` |
| Offline runtime smoke | Node `v24.21.0`, API and web builds present, 122 migration directories |
| Saved image archive SHA256 | `d43871818d86aa759c72e2a0cecaafed7b57fcae1f20071e1c4cfff98dedbf25` |
| Retained image | [Artifact 12335427285](https://github.com/Vuritch/fourth-piramida/actions/runs/39576253609/artifacts/12335427285) |
| Artifact ZIP SHA256 | `cf2e5af634beb5d62c97c283747bec262ca61376eedc1a89b817da3b67e79e57` |
| Artifact size / retention | `1,181,510,750` bytes / 14 days |

[Current-source release diagnostics 12335286908](https://github.com/Vuritch/fourth-piramida/actions/runs/39576253609/artifacts/12335286908)
retain the executed gate output (ZIP SHA256
`2b3840a4a8bcd8abe01382318b7828008c9b55ea41840d650eb0494cb4b88698`).
The saved-image checksum identifies `fourth-piramida.tar.gz`; the GitHub digest identifies the ZIP
containing that image and its metadata. The artifact contains `IMAGE_ID`, `runtime-smoke.json`,
`image-metadata.json` and `SHA256SUMS`. No production deployment or data migration was performed.
A later documentation-only closing commit does not alter this tested application source.

## Original qualified closure snapshot

This follow-up supersedes the file-wide exception mechanism in the earlier
[Package A baseline](release-evidence-2026-10-21-package-a.md). It does not claim that the known
statement-notification or mail-outcome defects have been repaired, or that production is certified.

## Completed changes

- API tests emit a separate structured Node report. Only the exact named assertion, values,
  operator and source location listed in the manifest may be accepted in a qualified release run.
  Failed parent tests are accepted only when all their failed children match individually.
- File-wide allowances have been removed. Additional failures in any file, changed assertions,
  process crashes, cancellation and missing/incomplete reports fail verification.
- Schema creation, migration, test-process startup and cleanup failures always fail, independently
  of any test exception. The runner refuses to claim or clean an existing schema.
- The release gate requires an exact clean Git snapshot and checks the actual pnpm version.
- The Windows runtime helper selects the existing pinned Node installation using `.nvmrc` and
  restores PATH afterward; the machine's global Node installation is not modified.
- The legacy browser suite has its own advisory workflow, with setup/build/cleanup blocking,
  five-failure stop, explicit outcome summary and retained diagnostics. Maintained browser fixtures
  and the Wallet journey still block the release workflow.
- The first GitHub attempt exposed missing workspace build outputs in independent targeted jobs.
  Those jobs now build Access, Database and Localization exports before importing or bundling them.
  The failed attempt is retained as evidence rather than misclassified as an application regression.
- A subsequent strict run caught P2-04 competing with an actual background sender started by a
  prior route request. The route factory now permits a controlled dispatcher in tests; production
  still defaults to the same real dispatcher. C03 uses a pending controlled job rather than timing
  an external SMTP connection. The mail suite keeps all its assertions and no longer has an allowance.
- Image verification now includes a network-disabled runtime/package smoke check and explicitly
  records the image ID and saved-image checksum, with pipeline failures propagated.
- The cross-page localization browser test now waits for the new page's actual source content
  before editing. It retains the two-draft count assertion and additionally checks both saved
  translations; it does not rely on click completion or a fixed sleep to imply page readiness.
- That stronger check exposed an actual initial-search debounce race: an unchanged empty search
  could reset an early page-two navigation to page one. The editor now resets pagination only when
  the effective search query changes. No draft-retention or bulk-save assertion was removed.
- The first completed full gate then reached the historical secret scan, which reported two
  literal localhost invitation/verification tokens in the email showcase script. Review confirmed
  that the script supplies fixed demo strings, not issued authentication credentials. The two
  commit/file/rule/line fingerprints are individually listed in `.gitleaksignore`; no source path
  or general token pattern is exempted. The history scan now runs before the long release gate.
  Its generated SARIF report is moved into ignored `test-results/` before the clean-source guard;
  a fresh checkout verified that scanning and retaining the report leave the source clean.
- The earlier evidence record corrects the isolated-file pass count, Dockerfile checksum and
  location/meaning of the C03 failure. Historical outcomes are retained rather than relabeled.

## Focused verification

- `scripts/api-test-policy.test.mjs`: 20/20 passed on Windows and Linux with Node 24.21.0, including actual child-runner
  reporting and injected schema, migration, startup, cleanup, timeout and crash failures.
- Access-policy smoke through the updated API runner: 3/3 passed.
- Before the mail fixture repair, both real known-failure files ran in fresh migrated schemas. Only the exact statement-count
  assertion at 89:12 and initial C03 idle-drain assertion at 612:14 were accepted; the runner exited 0
  with visible `[known-failure]` records. No file-wide allowance was used.
- Focused log: `test-results/package-a-assertion-check.log` (local ignored evidence).
- After repair, all 14 mail integration checks and 14 mail-security units passed with no mail allowance.
- All 21 settings/localization browser checks passed. The unchanged-query regression fails against
  the original effect and passes against the fixed editor. API/web typecheck, lint and the API
  contract audit passed; the contract audit retained all 422 routes with no unresolved mounts.
- Gitleaks 8.24.3 history scan passed locally with the two exact reviewed fingerprints. Temporarily
  removing those entries reproduced exactly those two findings; the original ignore file was
  restored in a `finally` block. The final remote history-scan step also passed.

## Original frozen source and remote verification — b4bc3f2

Source commit: `b4bc3f2e07e63c5ee3f4dd36e5e2b9008c991bed`, branch `Omar`.
Runtime: Node `24.21.0`, pnpm `12.7.0`; 122 migrations through
`20261020160000_staff_roles_and_assignments`.

| Frozen input | SHA256 of Git-blob bytes |
| --- | --- |
| `pnpm-lock.yaml` | `c5048cfc647996e01a65f1f39a779fa984891f8db94e12001ffdd835c0c80cf6` |
| `deploy/Dockerfile` | `5cafbcede505d622d4c838825490eed0891f00ca933ac41ecdad470489b5d7e0` |
| `.dockerignore` | `d50fc6904fb1b9256801a2fbe78993307e75bc2c1a60607e2b35934cd5ebe92c` |
| Configuration-template aggregate, using the gate's ordered six-file algorithm | `9fbaedd727135acc3771882d73da77fb2bb88d36a1f7d9d40b06a9982df9257b` |

Project version remains `0.0.0`; the source commit and image identity identify this baseline.
The pinned Docker base is
`node:24.21.0-bookworm-slim@sha256:0e0ff40c39bc087845bfb27465a0df4ea419520094bc35842ff83dd8cbe6f9b6`.

[Release image verification 39550829120](https://github.com/Vuritch/fourth-piramida/actions/runs/39550829120)
checked this exact source. The current-source section above verifies the later pagination change
separately. A documentation-only closing commit does not change the application, test, migration,
build or workflow source of either recorded snapshot.

| Required job | Result |
| --- | --- |
| History secret scan | Passed |
| Targeted access | Passed |
| Targeted Wallet integration | Passed |
| Targeted Wallet browser | Passed |
| Targeted browser fixtures | Passed |
| Full release gate | Passed |
| Image build, runtime smoke and retained artifact | Passed |

The `b4bc3f2` gate ran on a clean checkout (`dirty=false`). Its API totals below were summed from
the shared-schema and 13 isolated-file summaries in the retained log; no API test was cancelled
or skipped.

| b4bc3f2 gate check | Executed result |
| --- | --- |
| Source packaging and proxy-route inventory | Passed; 1,194 tracked source/configuration files |
| Test-runner exception/infrastructure policy | 20/20 |
| Forward migrations and schema validation | 122 applied in an owned isolated schema; validation passed |
| Typecheck, lint and i18n | Passed |
| Settings/localization | 21/21 |
| Inputs | 88/88 |
| Partner editing | 23/23 |
| Auth recovery | 26/26 |
| Access | 3/3 policy, 14/14 PostgreSQL/HTTP, 9/9 browser |
| Wallet integration and Wallet browser | Passed |
| Audit page | 13/13 |
| Catalog recovery | 6/6 |
| Full API suite | 631/632; one exact statement-notification assertion qualified; zero cancelled/skipped |
| Mail remediation integration within API suite | 14/14; no exception |
| Unit coverage run | 218/218 tests; unit-run line coverage 50.44% |
| API contract audit | 422 Express routes, 323 Next routes, zero unresolved mounts |
| Dependency audit at high severity | No known vulnerabilities reported |
| Build | Passed |
| History secret scan | 21 commits scanned; no findings after the two exact reviewed demo-string exceptions |

Git-blob hashes and workflow/job identifiers are retained in
`test-results/package-a-closure/source-baseline.json`; downloaded job logs are in the same ignored
directory. The earlier Windows checkout used CRLF for its lockfile/configuration templates, so
its native-byte hashes differ from Linux/Git-blob hashes without implying different content.
Independent image builds are identified by their own image/archive digests and source labels.

The preceding [run 39548278825](https://github.com/Vuritch/fourth-piramida/actions/runs/39548278825)
on `3584217` passed the full release gate and all four targeted jobs: API 631/632 with only the
exact statement exception; mail integration 14/14; coverage units 218/218; build, contract and
dependency audits passed. Its later history scan reported the two reviewed showcase strings and
correctly blocked the image. Run `39550390753` then passed the scan but correctly rejected the
scanner's untracked SARIF output at the clean-source guard. The final source adds only the exact
fingerprints, earlier scan and diagnostic-report relocation; the table above records a fresh run
of every required check.

## Retained remote image — b4bc3f2

Run `39550829120` completed successfully on GitHub. Its image build, network-disabled runtime
smoke and upload all passed against the same frozen source as the full gate.

| Remote image evidence | Recorded value |
| --- | --- |
| Tag | `fourth-piramida:b4bc3f2e07e63c5ee3f4dd36e5e2b9008c991bed` |
| Docker-reported image ID | `sha256:c26dea3ad48b19b094f66b9f2eb94bb9758ecc70167cdc668403537d59e8a78d` |
| Source / OCI revision label | `b4bc3f2e07e63c5ee3f4dd36e5e2b9008c991bed` |
| Runtime smoke | Node `v24.21.0`, API build present, web build present, 122 migration directories |
| Saved `fourth-piramida.tar.gz` SHA256 | `39c94c151694709c210707a4fb9d072c2863222e16a77695185ca952f3c53a13` |
| GitHub artifact | [Image artifact 12323828082](https://github.com/Vuritch/fourth-piramida/actions/runs/39550829120/artifacts/12323828082) |
| Artifact name | `fourth-piramida-b4bc3f2e07e63c5ee3f4dd36e5e2b9008c991bed` |
| Artifact ZIP SHA256 | `6edb73638c04457d5257ed74947995554b5b040117f75a053674e26675ae6cab` |
| Artifact size | `1,181,484,183` bytes |
| Retention | 14 days, as configured in the workflow |

The artifact contains the saved image, `IMAGE_ID`, `runtime-smoke.json`, `image-metadata.json`
and `SHA256SUMS`. The saved-image hash and GitHub ZIP hash identify different files. This image
is retained for staging rehearsal; it has not been deployed by Package A.

[Release diagnostics 12323837633](https://github.com/Vuritch/fourth-piramida/actions/runs/39550829120/artifacts/12323837633)
retain the executed gate log and diagnostics (ZIP SHA256
`e4ceabcd2cbf0db1c3fe7c3baec15393ebb408f62d26c1cfc3eed460410b0228`).
Downloaded job logs and final run/artifact/API-count metadata are also retained in the local ignored
`test-results/package-a-closure/` directory. The large remote image archive was not downloaded merely
to inspect metadata; its build/smoke/checksum output and successful retained upload were verified.

## Independent local image verification

Commit `b4bc3f2` was checked out cleanly in a separate local checkout and built with
`deploy/Dockerfile`, the pinned base and the source-revision label. The build completed and its
network-disabled container smoke passed. No application service was started against production.

| Local image evidence | Recorded value |
| --- | --- |
| Tag | `fourth-piramida:package-a-b4bc3f2` |
| Docker-reported image ID | `sha256:b8060fa6475603185f4f93956488ab48119d869b80ea5f5ae604ee4389c6c6c3` |
| Platform manifest from build output | `sha256:48731366e11aff33051a1ae0a58aa6300cc4b7ba655026778683f15fcf1e899f` |
| Image config from build output | `sha256:38aeab7d896ad425c109360b9c113da21b308be71dd0f516e6302dc5cabf06c2` |
| Source label | `b4bc3f2e07e63c5ee3f4dd36e5e2b9008c991bed` |
| Runtime smoke | Node `v24.21.0`, API build present, web build present, exactly 122 migration directories |
| Size | `3,915,495,861` bytes |
| Built UTC | `2026-10-21T05:53:26.694539398Z` |

The build log and inspected runtime/metadata record are retained locally as
`test-results/package-a-closure/local-image-build.log` and `local-image.json`. The local engine
uses the manifest-list identity as its reported image ID; the config identity is recorded separately.
The remotely retained image has its own identities; matching source does not require matching
digests across independent builds.

## Remaining qualified exceptions and handoff

Only the statement test's exact assertion 89:12 (`strictEqual`, actual 2 versus expected 1) is
allowlisted. It records duplicate notifications from the legacy trigger and newer statement service.
The mail suite has no exception; its future failures block the gate. The underlying mail delivery/
audit outcome design remains Package C work.

[Legacy browser advisory 39544682426](https://github.com/Vuritch/fourth-piramida/actions/runs/39544682426)
ran on source `5cdd07f`: nine passed, five failed, 189 did not run, plus a fixture teardown error.
The workflow passed because its browser-test step is advisory; the tests did not pass. Failures
covered the old staff-template, Tour basics and cancellation selectors, malformed-booking-response
expectation and legacy recovery scenario. Teardown hit the last-active-owner protection. These
require individual review and must not all be classified as harmless stale selectors.

The Package B handoff uses the current-source verification section at the start of this report.
Its implementation plan is
[Work package B in the full audit plan](audit-verification-and-fix-plan-2026-10-20.md).
Preserve partner locking, reservations and immutable payout snapshots while implementing the
destination checks in Work package B. Production migration/history review, recovery rehearsal,
providers and independent financial UAT remain later release requirements.
