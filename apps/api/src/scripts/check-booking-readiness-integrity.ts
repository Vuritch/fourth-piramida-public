import { database } from "../database.js";
import { inspectBookingReadiness } from "../modules/bookings/booking-readiness-integrity.js";
try {
  const report = await database.$transaction(async tx => { await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY"); return inspectBookingReadiness(tx); }, { isolationLevel: "RepeatableRead", timeout: 60000 });
  console.log(JSON.stringify(report, null, 2));
} finally { await database.$disconnect(); }
