import { randomUUID } from "node:crypto";
import { runExclusiveDatabaseJob } from "@fourth-piramida/database";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { checkFinancialIntegrity } from "../../operational-jobs.js";
import { rebuildLedgerProjection } from "./ledger-projection.service.js";

export async function repairLedgerProjection(reason: string) {
  const note = reason.trim();
  if (note.length < 10 || note.length > 1000) throw new Error("Provide a repair reason between 10 and 1000 characters.");
  // Share the monitor's lock: it must not report an intermediate rebuild result
  // or overwrite this run's verified success/failure state.
  const run = await runExclusiveDatabaseJob(env.DATABASE_URL, 5, async () => {
    const startedAt = new Date(), started = performance.now();
    const projection = await database.$transaction(async tx => {
      const result = await rebuildLedgerProjection(tx);
      if (result.before > 0) await tx.administrativeAuditEvent.create({ data: {
        category: "FINANCE", entityType: "LEDGER_PROJECTION", entityId: randomUUID(), action: "LEDGER_PROJECTION_REBUILT",
        detail: JSON.stringify({ reason: note, ...result }),
      } });
      return result;
    }, { maxWait: 5000, timeout: 30000 });
    const verification = await checkFinancialIntegrity();
    // Reset the current failure streak only after the full real check succeeds.
    const completed = { status: "COMPLETED", startedAt, finishedAt: new Date(), durationMs: Math.round(performance.now() - started), consecutiveFailures: 0, lastError: null };
    await database.operationalJobState.upsert({ where: { name: "financial_integrity" },
      create: { name: "financial_integrity", ...completed }, update: completed });
    return { projection, verification };
  });
  if (!run.acquired) throw new Error("The financial integrity check is already running. Retry after it finishes.");
  return run.result;
}
