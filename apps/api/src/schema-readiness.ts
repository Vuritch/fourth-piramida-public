import { readdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { database, databaseSchemaSql } from "./database.js";
import { temporaryDatabaseFailure } from "./operational-error.js";

export async function requireCurrentDatabaseSchema() {
  const directory = new URL("../../../packages/database/prisma/migrations/", import.meta.url);
  const expected = (await readdir(directory, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  let applied: { migration_name: string; checksum: string }[] | undefined;
  const deadline = Date.now() + 15_000;
  while (!applied) {
    try {
      applied = await database.$queryRawUnsafe(`SELECT migration_name, checksum FROM ${databaseSchemaSql}."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`);
    } catch (cause) {
      if (Date.now() < deadline && temporaryDatabaseFailure(cause)) {
        await delay(500);
        continue;
      }
      throw new Error("Database migrations are unavailable. Run the migration service before starting the application.", { cause });
    }
  }
  const names = new Set(applied.map((row) => row.migration_name));
  const pending = expected.filter((name) => !names.has(name));
  if (pending.length) {
    console.error(`[schema-readiness] Database has ${pending.length} pending migration(s):`, pending);
    throw new Error(`Database has ${pending.length} pending migration(s). For local development, run 'pnpm --filter @fourth-piramida/database db:migrate:deploy'. For deployments, run the migration service before startup.`);
  }
  // The migration engine owns checksum/drift validation. Startup only gates
  // presence, avoiding platform newline differences in restored databases.
  return { applied: expected.length };
}
