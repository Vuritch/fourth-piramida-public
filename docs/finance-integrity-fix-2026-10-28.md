# Financial report summary repair — 28 October 2026

## Confirmed problem

The local demo schema contained **56 daily-report projection mismatches**:

- **53 obsolete summary groups** had no matching original ledger movements.
- **3 missing summary groups** corresponded to the three deterministic showcase ledger entries.
- No existing matched summary had a different amount/count, and there were **zero unresolved statement mismatches**.

The showcase setup deleted old ledger history and inserted sample statement movements while disabling normal PostgreSQL trigger execution. It did not rebuild the daily report projection. Its connection-wide `SET session_replication_role` statements were also issued independently through a connection pool; the setting was not reliably scoped to every intended fixture write or reset on the same connection. Current normal posting triggers were enabled and bound to the correct schema. The 927 count was the monitor's stored failure streak, not a count of failed bookings.

The read-only diagnosis and a complete backup of the original projection rows are retained in `artifacts/finance-integrity-fix-2026-10-28/before.json`. The original records contained seven ledger entries, two financial operations, four postings, one wallet, one reservation, no wallet events, four statements and three statement lines.

## Applied local repair

The explicit local repair rebuilt the derived daily summaries from the current authoritative ledger, inserting the **3 missing groups** and removing the **53 obsolete groups**. The other matching groups were retained. A database transaction and ledger/projection locks prevent a concurrent posting being missed or counted twice. The normal integrity-job lock prevents the monitor seeing an intermediate result. The repair was recorded as `LEDGER_PROJECTION_REBUILT` in the administrative audit trail.

The subsequent real integrity check returned:

```json
{"projectionMismatches":0,"statementMismatches":0}
```

Only after that successful check was the monitor marked `COMPLETED`, with `consecutiveFailures: 0` and `lastError: null`. The old state and repair reason remain in the evidence/audit record. The alert was resolved through verified data repair.

**Before/after row counts and content fingerprints for all eight original financial tables matched exactly.** Original transactions, operation/posting records, wallets, reservations, wallet events, statements and statement lines were unchanged. See `after.json` and `verification-final.log` in the same artifact directory.

## Prevention and maintenance

- Added an atomic projection rebuild service that preserves UTC posting days, partner/currency/type separation, zero-sum movements and exact movement counts. Matching rows are not rewritten; repeated repair is a no-op.
- Extended the existing reconciliation script with an explicit `--apply --reason` mode restricted to local non-production databases. Its default command remains read-only. A short/missing reason is rejected.
- Changed both showcase fixture bypass blocks to use a pinned transaction connection and `SET LOCAL`. Failed imports roll back their writes/settings. Each successful fixture block rebuilds its projection before commit.
- Applied the existing local/disposable sample-seed guard before showcase mutations. The entire showcase seed now verifies financial integrity before reporting success.
- Documented the maintenance command and retained the database's original posting/immutability guards.

The destructive showcase seed was **not run against the user's current database**. Only the tested projection repair was applied there.

## Verification and limits

Database integration tests use separately owned `fp_test_*` schemas, never the demo schema. They exercise missing/orphan/incorrect groups; UTC boundary dates; currency and partner separation; zero amounts with nonzero movement counts; rollback; idempotency/audit counts; continued normal trigger updates; pinned fixture replacement; rollback restoring trigger behavior; concurrent postings; job-lock contention; and preservation of issued statements. A separate test confirms that another statement integrity failure cannot be cleared by this projection repair. Existing integrity and statement reconciliation checks are also run.

Final validation passed **13 checks**: eight new repair/fixture/concurrency regressions, two existing integrity/statement regressions, two Partner ledger/report regressions, and the sample-data guard test. API TypeScript checking, production API build and repository lint passed. A fresh read-only integrity command again returned zero projection and statement mismatches, the eight original-table fingerprints still matched, and the running API readiness endpoint returned HTTP 200. All 2,258 original fixture string/number/boolean literals were also compared before/after and retained; the fixture changes concern execution/consistency, not amounts or financial policies.

The full destructive showcase seed was not rerun as part of validation; the shared fixture transaction used by both changed blocks was tested in the disposable database, and the complete seed source was typechecked/built. This repair resolves the reported daily-summary inconsistency; it is not a full audit or certification of every finance/payment workflow.
