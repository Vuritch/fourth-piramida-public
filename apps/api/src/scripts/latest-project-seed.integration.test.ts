import assert from "node:assert/strict";
import test from "node:test";
const url = process.env["TEST_DATABASE_URL"];
test("Latest seed uses current policies, creates coherent fixtures, and preserves edits on rerun", {
  skip: !url
}, async () => {
  process.env["DATABASE_URL"] = url!;
  process.env["ALLOW_LOCAL_SAMPLE_SEED"] = "true";
  process.env["SMTP_HOST"] = "";
  process.env["SMTP_FROM"] = "";
  const {
    database: db
  } = await import("../database.js");
  const {
    seedLatestProject
  } = await import("./latest-project-seed.js");
  const {
    BookingAmendmentService
  } = await import("../modules/bookings/booking-amendment.service.js");
  const {
    BookingOperationalCompletionService
  } = await import("../modules/bookings/booking-operational-completion.service.js");
  const {
    inspectBookingLifecycle
  } = await import("../modules/bookings/booking-lifecycle-integrity.js");
  const {
    inspectBookingReadiness
  } = await import("../modules/bookings/booking-readiness-integrity.js");
  const {
    bookingExtraServiceDetails
  } = await import("../modules/bookings/booking-extra-service-details.js");
  const admin = await db.user.create({
    data: {
      name: "Seed verification Admin",
      email: "latest-seed-admin@example.invalid",
      role: "PLATFORM_ADMIN"
    }
  });
  const company = await db.partnerCompany.create({
    data: {
      legalName: "Fictional seed verification Partner",
      status: "ACTIVE"
    }
  });
  await db.user.create({
    data: {
      name: "Seed verification Partner",
      email: "latest-seed-partner@example.invalid",
      role: "PARTNER_ADMIN",
      partnerCompanyId: company.id
    }
  });
  const secondCompany = await db.partnerCompany.create({
    data: {
      legalName: "Second fictional seed verification Partner",
      status: "ACTIVE"
    }
  });
  await db.user.create({
    data: {
      name: "Second verification Partner",
      email: "latest-seed-partner-2@example.invalid",
      role: "PARTNER_ADMIN",
      partnerCompanyId: secondCompany.id
    }
  });
  try {
    const first = await seedLatestProject(96);
    assert.equal(first.products, 60);
    assert.equal(first.bookingCount, 192);
    assert.equal(first.extras, 156);
    assert.ok(first.documents >= 12);
    assert.ok(first.ledger > 0);
    assert.ok(first.statements > 0);
    assert.equal(await db.outboundMail.count(), 0);
    const rows = await db.booking.findMany({
      include: {
        commercialSnapshot: true,
        capacityReservation: true,
        amendments: true
      }
    });
    const pending = rows.find(x => x.amendments.some(a => a.status === "PENDING"))!;
    assert.equal(pending.approvalStatus, "CONFIRMED");
    assert.equal(pending.capacityReservation?.status, "CONFIRMED");
    const impact = await new BookingAmendmentService().impact(pending.id, pending.amendments[0]!.id);
    assert.ok(impact.previewToken);
    for (const row of rows.filter(x => x.approvalStatus === "CONFIRMED")) {
      assert.equal(row.businessRulesVersion, 2);
      assert.ok(row.commercialSnapshot);
      const details = row.commercialSnapshot!.details as {
        requirements: unknown;
        serviceTiming: {
          serviceStartsAt: string;
          serviceEndsAt: string;
        };
      };
      assert.ok(details.requirements);
      assert.equal(details.serviceTiming.serviceStartsAt, row.serviceStartsAt!.toISOString());
      assert.equal(details.serviceTiming.serviceEndsAt, row.serviceEndsAt!.toISOString());
      if (row.exceptionStatus === "CANCELLED") assert.equal(row.capacityReservation?.status, "RELEASED");
    }
    const approved = rows.find(x => x.amendments.some(a => a.status === "APPLIED"))!;
    assert.equal(approved.serviceTimingSource, "CONFIRMATION");
    const warnings = rows.filter(x => x.completionStatus === "COMPLETED" && x.readinessStatus === "NOT_READY");
    assert.ok(warnings.length > 0);
    assert.ok(warnings.every(x => Array.isArray(x.missingRequirements) && x.missingRequirements.length > 0));
    const cancellations = rows.filter(x => x.exceptionStatus === "CANCELLED");
    assert.ok(cancellations.length > 0);
    await new BookingOperationalCompletionService().run();
    for (const row of cancellations) assert.notEqual((await db.booking.findUniqueOrThrow({
      where: {
        id: row.id
      }
    })).completionStatus, "COMPLETED");
    const partial = await db.booking.findFirstOrThrow({
      where: {
        partnerCompanyId: company.id,
        partnerReference: {
          endsWith: "-043"
        },
        exceptionStatus: "NONE"
      }
    });
    const details = await bookingExtraServiceDetails(partial.id, company.id);
    assert.ok(details.lines.some(x => x.pricingUnit === "PER_BOOKING" && x.remainingQuantity === 1));
    assert.ok(details.lines.some(x => x.pricingUnit === "PER_UNIT" && x.remainingQuantity === 2));
    assert.equal((await inspectBookingLifecycle(db)).findingCount, 0);
    assert.equal((await inspectBookingReadiness(db)).affectedBookings, 0);
    await db.product.update({
      where: {
        id: approved.productId!
      },
      data: {
        name: "Manual catalog edit after seed"
      }
    });
    const immutable = JSON.stringify(await db.bookingCommercialSnapshot.findMany({
      orderBy: {
        bookingId: "asc"
      }
    }));
    const second = await seedLatestProject(96);
    assert.deepEqual(second, first);
    assert.equal((await db.product.findUniqueOrThrow({
      where: {
        id: approved.productId!
      }
    })).name, "Manual catalog edit after seed");
    assert.equal(JSON.stringify(await db.bookingCommercialSnapshot.findMany({
      orderBy: {
        bookingId: "asc"
      }
    })), immutable);
  } finally {
    await db.$disconnect();
  }
});
