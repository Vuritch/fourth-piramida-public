import { database } from "../database.js";
import { lockLedgerProjection, rebuildLedgerProjection } from "../modules/finance/ledger-projection.service.js";
import { assertSampleSeedAllowed } from "./sample-seed-guard.js";

/** Disposable local fixtures only; session settings and writes use one connection. */
type FixtureTransaction = Parameters<Parameters<typeof database.$transaction>[0]>[0];
export async function withShowcaseFinanceFixture<T>(work: (tx: FixtureTransaction) => Promise<T>): Promise<T> {
  assertSampleSeedAllowed();
  return database.$transaction(async tx => {
    await lockLedgerProjection(tx);
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = 'replica'");
    const value = await work(tx);
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = 'origin'");
    await rebuildLedgerProjection(tx);
    return value;
  }, { maxWait: 5000, timeout: 180000 });
}
