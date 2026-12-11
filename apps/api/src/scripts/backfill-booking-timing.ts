import { database } from "../database.js";
import { backfillLegacyBookingTiming } from "../modules/bookings/booking-timing-backfill.js";

try {
  console.log(JSON.stringify(await backfillLegacyBookingTiming({ apply: process.argv.includes("--apply"), seedCurrentDuration: process.argv.includes("--seed-current-duration") }), null, 2));
} finally { await database.$disconnect(); }
