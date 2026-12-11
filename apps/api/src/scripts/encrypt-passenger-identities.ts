import { database } from "../database.js";
import { assertEncryptionConfigured } from "../sealed-data.js";
import { encryptLegacyPassengerData } from "../modules/bookings/passenger-encryption-backfill.js";

try {
  assertEncryptionConfigured();
  const arguments_ = process.argv.slice(2);
  if (arguments_.some((argument) => argument !== "--apply")) throw new Error("Only --apply is supported; the default is a read-only dry run.");
  const result = await encryptLegacyPassengerData(arguments_.includes("--apply"));
  console.log(JSON.stringify({ event: "passenger_encryption_backfill", ...result }));
  if (result.conflicts) process.exitCode = 1;
} finally { await database.$disconnect(); }
