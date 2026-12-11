import { createPrismaClient } from "@fourth-piramida/database";
import { env } from "../../env.js";
import { measureDatabaseOperation } from "../../request-metrics.js";
import { AsyncLocalStorage } from "node:async_hooks";

export class SearchBusyError extends Error {
  constructor() { super("Search is busy. Please try again shortly or use a more specific booking reference."); this.name = "SearchBusyError"; }
}
// Expensive search cannot consume the booking/mutation connection pool.
const searchDatabase = createPrismaClient(env.DATABASE_URL, { poolMax: 2 });
const referenceDatabase = createPrismaClient(env.DATABASE_URL, { poolMax: 2 });
export const closeSearchDatabase = () => Promise.all([searchDatabase.$disconnect(), referenceDatabase.$disconnect()]);
const currentLane = new AsyncLocalStorage<boolean>();
const lanes = [{ active: 0, waiting: [] as Array<() => void> }, { active: 0, waiting: [] as Array<() => void> }];
export async function withSearchBudget<T>(work: () => Promise<T>, reference = false): Promise<T> {
  const lane = lanes[reference ? 1 : 0]!;
  if (lane.active >= 2) {
    if (lane.waiting.length >= 8) throw new SearchBusyError();
    await new Promise<void>((resolve, reject) => {
      const ready = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => { const index = lane.waiting.indexOf(ready); if (index >= 0) lane.waiting.splice(index, 1); reject(new SearchBusyError()); }, reference ? 1500 : 750);
      lane.waiting.push(ready);
    });
  } else lane.active++;
  try { return await currentLane.run(reference, work); }
  finally { const next = lane.waiting.shift(); if (next) next(); else lane.active--; }
}
export function querySearchRows<T>(sql: string, values: unknown[]): Promise<T> {
  const client = currentLane.getStore() ? referenceDatabase : searchDatabase;
  return measureDatabaseOperation(() => client.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '2500ms'");
    return tx.$queryRawUnsafe<T>(sql, ...values);
  }, { timeout: 3500, maxWait: 1000 }));
}
