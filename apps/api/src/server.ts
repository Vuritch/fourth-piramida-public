import { startOperationalJobs } from "./operational-jobs.js";
import { installFatalErrorHandlers } from "./fatal-errors.js";
import { requireCurrentDatabaseSchema } from "./schema-readiness.js";
import { createServer } from "node:http";

import { createApp } from "./app.js";
import { requireProductionMailDelivery, joinActiveMailDelivery } from "./mail.js";
import { database } from "./database.js";
import { serviceState } from "./service-state.js";
import { env } from "./env.js";
import { closeNotificationStreams } from "./modules/notifications/notification-stream.js";
import { closePdfRenderer } from "./modules/documents/pdf-renderer.js";
import { closePreparedDocumentDownloads } from "./modules/documents/document-pdf.service.js";
import { closeSearchDatabase } from "./modules/search/search-budget.js";
import { browsePublicCatalog, publicBrowseSchema } from "./modules/catalog/public-catalog-browse.js";

const port = env.PORT;
installFatalErrorHandlers("api");
await requireCurrentDatabaseSchema();
requireProductionMailDelivery();
const host = env.HOST;
const app = createApp();
const server = createServer(app);
const jobs = env.API_RUN_JOBS === "false" ? null : startOperationalJobs();

server.listen(port, host, () => {
  console.log(`Fourth Piramida API listening on http://${host}:${port}`);
  if (process.env["NODE_ENV"] === "production") {
    void browsePublicCatalog(publicBrowseSchema.parse({})).catch(() => {
      console.warn(JSON.stringify({ event: "public_catalog_warmup_failed" }));
    });
  }
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (serviceState.draining) return;
  serviceState.draining = true;
  console.log(`${signal} received. Closing HTTP server...`);
  const deadline = setTimeout(() => {
    console.error("Graceful shutdown exceeded 25 seconds; terminating.");
    server.closeAllConnections();
    process.exit(1);
  }, 25000);
  try {
    await closeNotificationStreams();
    closePreparedDocumentDownloads();
    await closePdfRenderer();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeIdleConnections();
    });
    await jobs?.stop();
    const mailDrain = await joinActiveMailDelivery(18000);
    if (mailDrain.timedOut) {
      console.warn("Outbound mail delivery timed out during shutdown.");
    }
    await closeSearchDatabase();
    await database.$disconnect();
    process.exitCode = mailDrain.timedOut ? 1 : 0;
  } catch {
    console.error("Failed to close the service cleanly.");
    process.exitCode = 1;
  } finally { clearTimeout(deadline); }
}

process.once("SIGINT", () => { void shutdown("SIGINT"); });
process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
