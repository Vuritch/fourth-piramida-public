import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { assertOwnedTestSchema } from "./test-schema.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { createPrismaClient } = require(path.join(root, "packages/database/dist/client.js"));
const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl || process.env.NODE_ENV === "production" || process.env.ALLOW_LOCAL_SAMPLE_SEED !== "true") {
  throw new Error("Set TEST_DATABASE_URL to an owned local test schema and opt in with ALLOW_LOCAL_SAMPLE_SEED=true.");
}
await assertOwnedTestSchema(databaseUrl);
const targetSchema = new URL(databaseUrl).searchParams.get("schema");
const database = createPrismaClient(databaseUrl);

async function run(db) {
  const statementId = "01a1c1ce-5b48-7ac2-a044-f4967ee72758";
  const partnerCompanyId = "01a0e5ca-85c7-7e29-bad0-ef1029ad02fe";

  console.log(`Disabling DB immutability triggers for test data seeding on schema [${targetSchema}]...`);
  const tables = [
    "partner_statement_lines",
    "partner_statements",
    "booking_customer_collections",
    "booking_exception_cases",
    "booking_cancellation_revisions",
  ];
  for (const table of tables) {
    await db.$executeRawUnsafe(`ALTER TABLE "${targetSchema}"."${table}" DISABLE TRIGGER USER;`);
  }

  try {
    console.log("Finding statement and target lines...");
    const statement = await db.partnerStatement.findUniqueOrThrow({
      where: { id: statementId },
      include: { lines: true },
    });

    // Find B2B charge lines to convert into edge cases
    const b2bLines = statement.lines.filter(l => l.type === "BOOKING_B2B_CHARGE" && l.bookingId);
    if (b2bLines.length < 6) {
      throw new Error("Not enough B2B lines to convert cases");
    }

    const [lineFullCancel, linePartialCancel, linePartialFee, lineNoShow, lineFpCash, lineAgencyCash] = b2bLines;

    console.log("Configuring Case 1: Complete Cancellation with Fee...");
    await db.booking.update({
      where: { id: lineFullCancel.bookingId },
      data: {
        exceptionStatus: "CANCELLED",
        cancelledEntitlementAmount: 240,
      },
    });
    await db.bookingCancellationRevision.deleteMany({
      where: { bookingId: lineFullCancel.bookingId },
    });
    await db.bookingExceptionCase.deleteMany({
      where: { bookingId: lineFullCancel.bookingId },
    });
    await db.bookingExceptionCase.create({
      data: {
        bookingId: lineFullCancel.bookingId,
        kind: "CANCELLATION",
        status: "APPLIED",
        systemDecided: true,
        decidedAt: new Date(),
        requestNote: "Cancelled by guest within 24h penalty window.",
        currencyCode: "PLN",
        affectedAdultCount: 2,
        affectedChildCount: 0,
        affectedInfantCount: 0,
        affectedEntitlementAmount: 240,
        finalAmount: 240,
        proposedAmount: 240,
        policySnapshot: {
          reason: "Cancelled by guest within 24h penalty window (50% fee).",
        },
      },
    });
    await db.partnerStatementLine.update({
      where: { id: lineFullCancel.id },
      data: {
        type: "CANCELLATION_CHARGE",
        signedAmount: 240,
        memo: "Tour Cancellation Fee (Standard Policy 50%)",
      },
    });

    console.log("Configuring Case 2: Partial Cancellation (Part Attended, Part Cancelled with Fee)...");
    await db.booking.update({
      where: { id: linePartialCancel.bookingId },
      data: {
        adultCount: 2,
        childCount: 0,
        infantCount: 0,
        exceptionStatus: "NONE",
        cancelledEntitlementAmount: 180,
      },
    });
    await db.bookingCancellationRevision.deleteMany({
      where: { bookingId: linePartialCancel.bookingId },
    });
    await db.bookingExceptionCase.deleteMany({
      where: { bookingId: linePartialCancel.bookingId },
    });
    await db.bookingExceptionCase.create({
      data: {
        bookingId: linePartialCancel.bookingId,
        kind: "CANCELLATION",
        status: "APPLIED",
        systemDecided: true,
        decidedAt: new Date(),
        requestNote: "Partial party cancellation: 2 adults cancelled with fee, 2 attended.",
        currencyCode: "PLN",
        affectedAdultCount: 2,
        affectedChildCount: 0,
        affectedInfantCount: 0,
        affectedEntitlementAmount: 180,
        finalAmount: 180,
        proposedAmount: 180,
        policySnapshot: {
          reason: "Partial party cancellation: 2 adults cancelled with fee, 2 attended.",
        },
      },
    });
    // Active pax charge line
    await db.partnerStatementLine.update({
      where: { id: linePartialCancel.id },
      data: {
        type: "BOOKING_B2B_CHARGE",
        signedAmount: 480,
        memo: "Tour Charge (2 Adults Attended)",
      },
    });
    // Cancellation fee line for the same booking
    await db.partnerStatementLine.update({
      where: { id: linePartialFee.id },
      data: {
        bookingId: linePartialCancel.bookingId,
        type: "CANCELLATION_CHARGE",
        signedAmount: 180,
        memo: "Partial Cancellation Fee (2 Adults Cancelled)",
      },
    });

    console.log("Configuring Case 3: No-Show Booking with Fee...");
    await db.booking.update({
      where: { id: lineNoShow.bookingId },
      data: {
        exceptionStatus: "NO_SHOW",
        cancelledEntitlementAmount: 320,
      },
    });
    await db.partnerStatementLine.update({
      where: { id: lineNoShow.id },
      data: {
        type: "NO_SHOW_CHARGE",
        signedAmount: 320,
        memo: "No-Show Fee (Guests Did Not Attend Service)",
      },
    });

    console.log("Configuring Case 4: FP Driver Cash Collection...");
    await db.bookingCustomerCollection.deleteMany({
      where: { bookingId: lineFpCash.bookingId },
    });
    await db.bookingCustomerCollection.create({
      data: {
        booking: { connect: { id: lineFpCash.bookingId } },
        collector: "FOURTH_PIRAMIDA",
        kind: "PAYMENT",
        signedAmount: 350,
        currencyCode: "PLN",
        method: { connect: { code: "DEMO_CASH" } },
        recordingSource: "MANUAL",
        reference: "FP-DRIVER-CASH-001",
        recordedBy: { connect: { id: "01a0e3b1-b347-7521-8b0d-8b141e4aab67" } },
        occurredAt: lineFpCash.postedAt,
      },
    });
    // Find an existing FP collection line on statement and link it to this booking
    const fpCollectionLine = statement.lines.find(l => l.type === "FP_COLLECTION_APPLIED_TO_B2B");
    if (fpCollectionLine) {
      await db.partnerStatementLine.update({
        where: { id: fpCollectionLine.id },
        data: {
          bookingId: lineFpCash.bookingId,
          signedAmount: -350,
          memo: "FP Driver Cash Collection Applied Against Statement Balance",
        },
      });
    }

    console.log("Configuring Case 5: Agency Office Cash (Informational)...");
    await db.bookingCustomerCollection.deleteMany({
      where: { bookingId: lineAgencyCash.bookingId },
    });
    await db.bookingCustomerCollection.create({
      data: {
        booking: { connect: { id: lineAgencyCash.bookingId } },
        collector: "PARTNER",
        kind: "PAYMENT",
        signedAmount: 400,
        currencyCode: "PLN",
        method: { connect: { code: "DEMO_CASH" } },
        recordingSource: "MANUAL",
        reference: "AGENCY-OFFICE-CASH-001",
        recordedBy: { connect: { id: "01a0e3b1-b347-7521-8b0d-8b141e4aab67" } },
        occurredAt: lineAgencyCash.postedAt,
      },
    });
    await db.partnerStatementLine.update({
      where: { id: lineAgencyCash.id },
      data: {
        signedAmount: 600,
        memo: "Tour Charge (400 PLN Office Cash Collected by Agency)",
      },
    });

    console.log("Refreshing booking snapshots for statement...");
    const { statementBookingContext } = await import("../apps/api/dist/modules/finance/statement-booking-context.js");
    const allLines = await db.partnerStatementLine.findMany({
      where: { statementId },
    });
    const allBookingIds = [...new Set(allLines.flatMap(l => l.bookingId ? [l.bookingId] : []))];
    const freshSnapshots = await statementBookingContext(
      db,
      allBookingIds,
      statement.currencyCode,
      statement.periodStart,
      statement.periodEnd
    );

    // Recalculate exact closing balance to ensure 100% mathematical reconciliation
    let netLines = 0n;
    for (const l of allLines) {
      const raw = String(l.signedAmount);
      const isNeg = raw.startsWith("-");
      const absRaw = isNeg ? raw.slice(1) : raw;
      const parts = absRaw.split(".");
      const whole = BigInt(parts[0] || "0");
      const fraction = BigInt((parts[1] || "").padEnd(2, "0").slice(0, 2));
      const cents = whole * 100n + fraction;
      netLines += isNeg ? -cents : cents;
    }
    const openParts = String(statement.openingBalance).split(".");
    const openWhole = BigInt(openParts[0] || "0");
    const openFrac = BigInt((openParts[1] || "").padEnd(2, "0").slice(0, 2));
    const openCents = openWhole * 100n + openFrac;
    const closeCents = openCents + netLines;
    const isCloseNeg = closeCents < 0n;
    const absClose = isCloseNeg ? -closeCents : closeCents;
    const newClosing = `${isCloseNeg ? "-" : ""}${absClose / 100n}.${String(absClose % 100n).padStart(2, "0")}`;

    await db.partnerStatement.update({
      where: { id: statementId },
      data: {
        bookingSnapshots: freshSnapshots,
        closingBalance: newClosing,
      },
    });

    console.log(`Statement ${statementId} updated successfully!`);
    console.log(`Opening Balance: ${statement.openingBalance}`);
    console.log(`Net Period Activity: ${(Number(netLines) / 100).toFixed(2)}`);
    console.log(`Closing Balance: ${newClosing}`);
    console.log("All full cases (complete cancel, partial cancel, no-show, FP driver cash, agency cash) are now live!");
  } finally {
    console.log(`Re-enabling DB immutability triggers on schema [${targetSchema}]...`);
    for (const table of tables) {
      await db.$executeRawUnsafe(`ALTER TABLE "${targetSchema}"."${table}" ENABLE TRIGGER USER;`);
    }
  }
}

try {
  await database.$transaction(run, { timeout: 60_000 });
} finally {
  await database.$disconnect();
}
