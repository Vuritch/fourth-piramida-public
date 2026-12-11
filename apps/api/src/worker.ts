import { database } from "./database.js";
import { installFatalErrorHandlers } from "./fatal-errors.js";
import { requireCurrentDatabaseSchema } from "./schema-readiness.js";
import { requireProductionMailDelivery } from "./mail.js";
import { startOperationalJobs } from "./operational-jobs.js";
import { serviceState } from "./service-state.js";

requireProductionMailDelivery();
installFatalErrorHandlers("worker");
await requireCurrentDatabaseSchema();
const jobs = startOperationalJobs();
const keepAlive = setInterval(() => {}, 3600000);
async function shutdown() {
  if (serviceState.draining) return;
  serviceState.draining = true; clearInterval(keepAlive);
  const deadline = setTimeout(() => process.exit(1), 25000);
  try { await jobs.stop(); await database.$disconnect(); }
  catch { console.error("Worker shutdown failed."); process.exitCode = 1; }
  finally { clearTimeout(deadline); }
}
process.once("SIGINT", () => { void shutdown(); });
process.once("SIGTERM", () => { void shutdown(); });
