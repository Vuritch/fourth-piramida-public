import { createPrismaClient, currentDatabaseJob, assertDatabaseJobOwnership } from "@fourth-piramida/database";

import { env } from "./env.js";
import { measureDatabaseOperation } from "./request-metrics.js";
import { scopeQuery } from "./access-context.js";

const schema = new URL(env.DATABASE_URL).searchParams.get("schema") ?? "public";
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema)) {
  throw new Error("DATABASE_URL contains an invalid PostgreSQL schema name.");
}
export const databaseSchemaSql = `"${schema}"`;

const measured = (client: ReturnType<typeof createPrismaClient>) => client.$extends({
  name: "request-operation-metrics",
  query: { $allOperations: ({ args, query, model, operation }) => {
    assertDatabaseJobOwnership();
    return measureDatabaseOperation(() => query(scopeQuery(model, operation, args) as typeof args));
  } },
});
const requestDatabase = measured(createPrismaClient(env.DATABASE_URL, { poolMax: env.DATABASE_POOL_MAX }));
const jobClients = new WeakMap<ReturnType<typeof createPrismaClient>, typeof requestDatabase>();
export const database = new Proxy(requestDatabase, { get(target, property) {
  const job = currentDatabaseJob();
  if (job) {
    job.signal.throwIfAborted();
    let client = jobClients.get(job.client);
    if (!client) { client = measured(job.client); jobClients.set(job.client, client); }
    const value = Reflect.get(client, property); return typeof value === "function" ? value.bind(client) : value;
  }
  const value = Reflect.get(target, property); return typeof value === "function" ? value.bind(target) : value;
} });
