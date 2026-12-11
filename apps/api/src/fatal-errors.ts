import { writeSync } from "node:fs";
import { operationalError } from "./operational-error.js";
export function installFatalErrorHandlers(service: "api" | "worker") {
  const terminate = (error: unknown) => {
    if (process.env["NODE_ENV"] !== "production") {
      console.error(`[${service}] Fatal process failure:`, error);
    }
    writeSync(2, JSON.stringify({ level: "fatal", event: "process_failure", service, ...operationalError(error) }) + "\n");
    // Never continue serving after an uncaught error. The process manager restarts us.
    process.exit(1);
  };
  process.once("uncaughtException", terminate);
  process.once("unhandledRejection", terminate);
}
