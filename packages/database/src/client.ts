import { PrismaPg } from "@prisma/adapter-pg";
import { Pool, type PoolClient } from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

import { PrismaClient } from "./generated/prisma/client.ts";
export { Prisma } from "./generated/prisma/client.ts";

export function databaseTimeouts() {
  const read = (name: string, fallback: number) => {
    const value = Number(process.env[name] ?? fallback);
    if (!Number.isInteger(value) || value < 100 || value > 300000) throw new Error(`${name} must be between 100 and 300000 milliseconds.`);
    return value;
  };
  return { statement_timeout: read("DATABASE_STATEMENT_TIMEOUT_MS", 30000), lock_timeout: read("DATABASE_LOCK_TIMEOUT_MS", 5000) };
}

export function createPrismaClient(connectionString: string, options: { poolMax?: number; pool?: Pool } = {}): PrismaClient {
  const schema = new URL(connectionString).searchParams.get("schema") ?? "public";
  const poolMax = options.poolMax ?? Number(process.env["DATABASE_POOL_MAX"] ?? "5");

  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema)) {
    throw new Error("DATABASE_URL contains an invalid PostgreSQL schema name.");
  }
  if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 100) {
    throw new Error("DATABASE_POOL_MAX must be an integer from 1 to 100.");
  }

  const adapter = new PrismaPg(options.pool ?? { connectionString, max: poolMax, ...databaseTimeouts(),
    connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000 }, { schema });
  return new PrismaClient({ adapter });
}

export type DatabaseClient = ReturnType<typeof createPrismaClient>;

type DatabaseJob = { client: DatabaseClient; signal: AbortSignal };
const databaseJob = new AsyncLocalStorage<DatabaseJob>();
export function currentDatabaseJob() { return databaseJob.getStore(); }
export function assertDatabaseJobOwnership() { databaseJob.getStore()?.signal.throwIfAborted(); }

// A dedicated session keeps the job lock outside the request pool and avoids a long transaction.
export async function runExclusiveDatabaseJob(connectionString: string, key: number,
  work: (context: { signal: AbortSignal }) => Promise<unknown>): Promise<{ acquired: boolean; result?: unknown }> {
  // Job queries and the advisory lock use the very same physical connection.
  // Losing ownership rolls back its transactions; replacement connections are
  // forbidden for this run, rather than silently allowing stale work to write.
  const pool = new Pool({ connectionString, max: 1, min: 1, idleTimeoutMillis: 0,
    connectionTimeoutMillis: 5000, ...databaseTimeouts(), application_name: "fourth_piramida_jobs" });
  const controller = new AbortController();
  let pinned: PoolClient | undefined, acquired = false, closing = false;
  const lost = () => { if (!closing && !controller.signal.aborted) controller.abort(new Error("Database job ownership was lost; work must retry.")); };
  pool.on("error", lost);
  pool.on("connect", client => {
    if (pinned && pinned !== client) { lost(); void client.end().catch(() => {}); return; }
    pinned = client;
    client.on("error", lost); client.on("end", () => { if (acquired) lost(); });
  });
  pool.on("remove", client => { if (acquired && client === pinned) lost(); });
  let jobClient: DatabaseClient | undefined;
  try {
    const lock = await pool.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_lock(734001, $1::integer) AS acquired", [key]);
    if (!lock.rows[0]?.acquired) return { acquired: false };
    acquired = true;
    jobClient = createPrismaClient(connectionString, { pool });
    let abort: (() => void) | undefined;
    try {
      const interrupted = new Promise<never>((_resolve, reject) => {
        abort = () => reject(controller.signal.reason); controller.signal.addEventListener("abort", abort, { once: true });
      });
      const result = await Promise.race([databaseJob.run({ client: jobClient, signal: controller.signal }, () => work({ signal: controller.signal })), interrupted]);
      controller.signal.throwIfAborted();
      return { acquired: true, result };
    } finally {
      if (abort) controller.signal.removeEventListener("abort", abort);
      if (!controller.signal.aborted) await pool.query("SELECT pg_advisory_unlock(734001, $1::integer)", [key]);
    }
  } finally {
    closing = true; controller.abort(new Error("Database job has finished."));
    await jobClient?.$disconnect().catch(() => {}); await pool.end();
  }
}
