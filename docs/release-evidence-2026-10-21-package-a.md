# Package A release evidence — 21 October 2026

Historical baseline: the local release gate and the release image build completed against the same clean source
commit. GitHub Actions had not run when this original record was written. The subsequent
[Package A closure](release-evidence-2026-10-21-package-a-closure.md) records the stricter runner,
additional fixes and remote verification against a newer frozen source commit.

## Frozen source baseline

| Item | Recorded value |
| --- | --- |
| Commit | `c9329016a75ca0bf28e70aac5f4fea4683d2ab89` |
| Branch | `Omar` |
| Gate worktree | clean (`dirty=false`) |
| Node | `24.21.0` |
| pnpm | `12.7.0` |
| Lockfile SHA256 | `fc888f32e74403337c3412fb54f8cfa7d76dfabf7cd7bb1582f5c6ea2db914ee` |
| Migrations | `122`, latest `20261020160000_staff_roles_and_assignments` |
| Configuration-template SHA256 | `ff431aa5e91b1f1e1c09fa7d5f9209f9c1f7b74c6b12b1bba8944011343001df` |
| Project version | `0.0.0` |
| `deploy/Dockerfile` SHA256 | `5cafbcede505d622d4c838825490eed0891f00ca933ac41ecdad470489b5d7e0` |
| `.dockerignore` SHA256 | `d50fc6904fb1b9256801a2fbe78993307e75bc2c1a60607e2b35934cd5ebe92c` |

The release gate printed this header before running any checks:

```text
Release baseline: commit=c9329016a75ca0bf28e70aac5f4fea4683d2ab89 dirty=false
node=24.21.0 pnpm=pnpm@12.7.0
lockfile=fc888f32e74403337c3412fb54f8cfa7d76dfabf7cd7bb1582f5c6ea2db914ee
migrations=122 latestMigration=20261020160000_staff_roles_and_assignments
configTemplate=ff431aa5e91b1f1e1c09fa7d5f9209f9c1f7b74c6b12b1bba8944011343001df
projectVersion=0.0.0 releaseGatedApiTests=2
```

## Local release gate

Command, with a fresh schema URL supplied through `TEST_DATABASE_URL` and `DATABASE_URL`:

```powershell
pnpm release:check
```

The gate created `fp_test_release_20261021063815`, applied all 122 migrations, ran the checks below,
and dropped the owned schema in its `finally` block. It exited `0`.

Full log: `test-results/release-gate-fp_test_release_20261021063815.log` (local, git-ignored).
CI uploads the equivalent log as the `release-diagnostics` artifact.

| Check | Result |
| --- | --- |
| `db:validate` | passed |
| `typecheck` | passed |
| `lint` | passed |
| `i18n:check` | passed |
| `test:settings-localization` | 21/21 |
| `test:inputs` | 88/88 |
| `test:partner-editing` | 23/23 |
| `test:auth-recovery` | 26/26 |
| `test:access` | 3/3 policy, 14/14 isolated PostgreSQL/HTTP, 9/9 browser |
| `test:wallet` | passed |
| `test:wallet:browser` | passed |
| `test:audit-page` | 13/13 |
| `test:catalog-recovery` | 6/6 |
| `test` | 629/632, with the three failures confined to the two release-gated files |
| Unit coverage run | 218/218 |
| API contract audit | passed |
| Dependency audit (`--audit-level high`) | no known vulnerabilities |
| `build` | passed; web compiled successfully |

### API isolation and release-gated failures

The shared-schema portion passed 606/606. The 13 order-sensitive files ran one at a time in fresh
migrated schemas: 11 files passed, and the two gated files produced the only failures.

| Gated file | Observed failure | Current follow-up |
| --- | --- | --- |
| `src/modules/finance/partner-statement.integration.test.ts` | One statement issue produced two Partner notifications, `New statement issued` and `Statement issue`; the test expects one. The legacy statement-event database trigger and the newer statement service both notify. | Reconcile the notification catalog before removing the gate. |
| `src/modules/notifications/mail-phase2-remediation.integration.test.ts` | `C03` fails at line 612 with `false !== true` in the initial `idleDrain.completed` assertion, before its timeout/abort assertions are reached. `P2-05` passed in this run; earlier runs recorded the expiry-state failure. | Mail outcome package. |

`RELEASE_KNOWN_FAILURES=1` is passed through the Turbo `test` task to `scripts/test-api.mjs`. The
runner allows failures only for files listed in `scripts/integration-isolation.json`; it printed a
`[known-failure]` marker for each gated file. The allowance in this historical run was file-level.
Package A closure replaces it with exact named assertion matching; additional failures and infrastructure errors are blocking.

## Release image

Built from the same clean commit with the pinned base image
`node:24.21.0-bookworm-slim@sha256:0e0ff40c39bc087845bfb27465a0df4ea419520094bc35842ff83dd8cbe6f9b6`:

```powershell
docker build -f deploy/Dockerfile -t fourth-piramida:package-a-c932901 .
```

| Item | Recorded value |
| --- | --- |
| Tag | `fourth-piramida:package-a-c932901` |
| Image ID / manifest-list digest | `sha256:30e97455346beafa9b26639cad70f44f7206a91d5559785904fdbde0d7fd004a` |
| Local `RepoDigest` | `fourth-piramida@sha256:30e97455346beafa9b26639cad70f44f7206a91d5559785904fdbde0d7fd004a` |
| Platform manifest | `sha256:fa6edc71b814f9ba5038ad61919eba732efe9749f1aec9a6f65bb528d8af0217` |
| Image config | `sha256:a75a42ee6d26978475df03264dd6a94de0792627b9422716f9e19164fff23b5c` |
| Size | `3,916,554,011` bytes (about 3.92 GB) |
| Built (UTC) | `2026-10-21T03:36:59.594619975Z` |
| Dockerfile SHA256 | `5cafbcede505d622d4c838825490eed0891f00ca933ac41ecdad470489b5d7e0` |
| `.dockerignore` SHA256 | `d50fc6904fb1b9256801a2fbe78993307e75bc2c1a60607e2b35934cd5ebe92c` |

The build log is `test-results/image-build-c932901.log`. A container smoke check returned:

```text
v24.21.0
true true true
```

The three booleans confirm `apps/api/dist/server.js`, `apps/web/.next/BUILD_ID` and
`packages/database/prisma/migrations` are present in the image. The application itself was not
started against production data as part of this check.

This build exposed and fixed a real packaging defect: the Dockerfile previously omitted
`packages/access/package.json`, so `pnpm install --frozen-lockfile` rejected the image build. The
fixed Dockerfile is part of commit `c932901`.

## Advisory full-browser suite

The full legacy Playwright suite was attempted on 21 October against a migrated browser schema. It
did not complete within 30 minutes and reached about 80 of 203 cases with many stale expectations.
A focused reproduction shows `e2e/access.spec.mjs` waiting for role-template buttons that the current
Partner Team screen no longer renders; its retained log is
`test-results/e2e-access-fp_test_e2e_20261020212723.log`.

The full suite is therefore advisory only. The release gate uses the maintained browser fixtures
listed above, and `e2e/wallet.spec.mjs` is excluded from the default Playwright configuration because
Wallet has its own `e2e/wallet.config.mjs` and `pnpm test:wallet:browser` path.

## CI status and remaining limits

- `.github/workflows/verify.yml` runs the release gate with retained diagnostics and targeted
  access/wallet/wallet-browser/browser jobs.
- `.github/workflows/release.yml` runs the same verification before building and retaining the image.
- Neither workflow had been observed running on GitHub at this historical baseline. The subsequent
  closure report records actual remote runs; the results above remain the original local evidence.
- This gate and image refer only to `c932901`. The immediately following evidence/artifact-path
  commits did not change application source. Later closure fixes have their own source commit and
  verification; this old gate does not certify them.
- Two API files were release-gated in this historical run. The closure removes the mail exception
  and replaces the statement file-wide allowance with one exact assertion. The legacy full-browser
  suite remains advisory with its actual failures recorded separately.
- The test schema and wallet schema were dropped after use. No production schema, financial history,
  or applied migration was modified.
