import { writeFile } from "node:fs/promises";
import { database } from "../database.js";
import { inspectBookingLifecycle } from "../modules/bookings/booking-lifecycle-integrity.js";

try {
  const result = await database.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const [mode] = await tx.$queryRaw<{ readonly: string }[]>`SELECT current_setting('transaction_read_only') AS readonly`;
    if (mode?.readonly !== "on") throw new Error("Integrity reporting requires a read-only transaction.");
    return { readOnly: true, ...await inspectBookingLifecycle(tx) };
  }, { isolationLevel: "RepeatableRead", timeout: 60000 });
  const path = process.argv.find((arg) => arg.startsWith("--output="))?.slice("--output=".length);
  const body = JSON.stringify(result, null, 2) + "\n";
  if (path) await writeFile(path, body);
  console.log(JSON.stringify({ readOnly: result.readOnly, inspected: result.inspected,
    findings: result.findingCount, affectedBookings: result.affectedBookings, ...(path ? { output: path } : {}) }));
} finally { await database.$disconnect(); }
