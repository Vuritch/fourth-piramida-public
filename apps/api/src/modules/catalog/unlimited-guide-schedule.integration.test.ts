import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));

test("unlimited language schedules integrate with booking, previews, exclusions and concurrency", { skip: !isolated }, async (t) => {
  process.env["DATABASE_URL"] = url!;
  const { database: db, databaseSchemaSql } = await import("../../database.js");
  const { GuideService } = await import("./guide.service.js");
  const { readUnlimitedGuideRules, scheduledLanguageAvailability } = await import("./unlimited-guide-schedule.js");
  const { PrismaPartnerCatalogRepository } = await import("./prisma-partner-catalog.repository.js");
  const { BookingCapacityService } = await import("../bookings/booking-capacity.service.js");
  const { BookingLifecycleService } = await import("../bookings/booking-lifecycle.service.js");
  const { BookingAmendmentService } = await import("../bookings/booking-amendment.service.js");
  const tag = "UNLIMITED_" + randomUUID().replaceAll("-", "").toUpperCase();
  const actor = await db.user.create({ data: { name: "Schedule admin", email: tag + "@example.invalid", role: "PLATFORM_ADMIN" } });
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const category = await db.productCategory.create({ data: { name: tag, code: tag } });
  const product = await db.product.create({ data: { name: "Unlimited schedule tour", code: tag, categoryId: category.id,
    serviceLocation: "Cairo", durationMinutes: 120, bookingUnit: "PER_PERSON", status: "PUBLISHED", guideLanguageMode: "REQUIRED", guestLanguageCodes: ["en", "pl"],
    availabilityPolicy: { create: { serviceMode: "SCHEDULED", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
    departureRules: { create: ["09:00", "14:00"].map((localTime) => ({ localTime, startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] })) },
    basePrices: { create: [{ chargeUnit: "ADULT", amount: "60", createdByUserId: actor.id }, { chargeUnit: "CHILD", amount: "30", createdByUserId: actor.id }] },
  } });
  const future = new Date(Date.now() + 5 * 366 * 86400000);
  future.setUTCHours(0, 0, 0, 0); future.setUTCDate(future.getUTCDate() + (7 - future.getUTCDay()) % 7);
  const date = (days = 0) => new Date(future.getTime() + days * 86400000);
  const iso = (days = 0) => date(days).toISOString().slice(0, 10);
  const service = new GuideService(), capacity = new BookingCapacityService();
  const input = { productId: product.id, languageCode: "en", weekdays: [0], departureLocalTimes: ["09:00"], unlimited: true };
  const createBooking = (days = 0) => db.booking.create({ data: { productId: product.id, partnerCompanyId: company.id, serviceDate: date(days),
    departureLocalTime: "09:00", approvalStatus: "SUBMITTED", adultCount: 1, guestLanguageCode: "en", leadGuestName: "Schedule fixture",
    leadGuestPhone: "+201000000000", pickupHotelName: "Fixture hotel", roomNumber: "101", settlementCurrencyCode: "USD", businessRulesVersion: 2,
    createdByUserId: actor.id, updatedByUserId: actor.id } });
  let bookings: Awaited<ReturnType<typeof createBooking>>[] = [];
  let frozen = "";
  const saved = async () => JSON.stringify({ booking: await db.booking.findUniqueOrThrow({ where: { id: bookings[0]!.id } }),
    snapshot: await db.bookingCommercialSnapshot.findUnique({ where: { bookingId: bookings[0]!.id } }),
    capacity: await db.capacityReservation.findUnique({ where: { bookingId: bookings[0]!.id } }),
    ledger: await db.ledgerEntry.findMany({ where: { bookingId: bookings[0]!.id } }) });
  try {
    await t.test("persists a true open-ended rule without generating dated assignments", async () => {
      assert.equal((await service.applyScheduleRule(input, actor.id)).unlimited, true);
      await service.applyScheduleRule(input, actor.id);
      assert.equal((await readUnlimitedGuideRules(db, [product.id])).length, 1);
      assert.equal(await db.guideAssignment.count({ where: { productId: product.id } }), 0);
      const overview = await service.getScheduleOverview(product.id);
      assert.equal(overview.schedules.find((row) => row.languageCode === "en")?.unlimited, true);
      const row = (await new PrismaPartnerCatalogRepository().listPublished("en", company.id, { search: tag }))[0]!;
      assert.equal(row.guideSchedules[0]!.patterns[0]!.endDate, null);
      assert.equal(JSON.stringify(row.guideSchedules).includes("guideId"), false);
    });
    await t.test("exact language/date/tour time slot coverage works five years ahead and reads do not write", async () => {
      assert.deepEqual(await scheduledLanguageAvailability(db, product.id, date()), [{ languageCode: "en", departureLocalTime: "09:00" }]);
      assert.deepEqual(await scheduledLanguageAvailability(db, product.id, date(1)), []);
      const coverage = await service.getCoverage(product.id, iso());
      assert.deepEqual(coverage.departures.find((row) => row.localTime === "09:00")!.assignedLanguages.map((row) => row.languageCode), ["en"]);
      assert.equal(coverage.departures.find((row) => row.localTime === "14:00")!.assignedLanguages.length, 0);
      assert.equal(await db.guideAssignment.count({ where: { productId: product.id } }), 0);
    });
    await t.test("concurrent reservations create one compatibility assignment and consistent held capacity", async () => {
      bookings = await Promise.all([createBooking(), createBooking()]);
      await Promise.all(bookings.map((booking) => capacity.reserve(booking.id, actor.id)));
      assert.equal(await db.guideAssignment.count({ where: { productId: product.id } }), 1);
      const rows = await db.booking.findMany({ where: { id: { in: bookings.map((row) => row.id) } }, include: { capacityReservation: true } });
      assert.equal(new Set(rows.map((row) => row.guideAssignmentId)).size, 1);
      assert(rows.every((row) => row.guideAssignmentId && row.capacityReservation?.status === "HELD" && row.capacityReservation.units === 1));
    });
    await t.test("confirmation and schedule reapplication preserve frozen booking, capacity and finance", async () => {
      bookings[0] = (await new BookingLifecycleService().confirm(bookings[0]!.id, actor.id)).booking;
      frozen = await saved();
      await db.product.update({ where: { id: product.id }, data: { durationMinutes: 240 } });
      await service.applyScheduleRule(input, actor.id);
      await service.applyScheduleRule({ productId: product.id, languageCode: "en", specificDates: [iso()], departureLocalTimes: ["09:00"] }, actor.id);
      assert.equal(await saved(), frozen);
      assert.equal(await db.guideAssignment.count({ where: { productId: product.id } }), 1);
    });
    await t.test("amendment impact is authoritative beyond the horizon and remains read-only", async () => {
      const row = bookings[0]!, amendments = new BookingAmendmentService();
      const request = await amendments.request(row.id, company.id, row.version, { serviceDate: iso(7) }, actor.id, "Move the booking to the next scheduled Sunday");
      const requested = await saved();
      const impact = await amendments.impact(row.id, request.id);
      assert.deepEqual(impact.after.language.availableLanguages, ["en"]);
      assert.equal(impact.after.language.selectedAvailable, true);
      assert.equal(await db.guideAssignment.count({ where: { productId: product.id } }), 1);
      assert.equal(await saved(), requested);
      await amendments.decide(row.id, request.id, actor.id, false, "Reject the schedule verification request after preview");
      bookings[0] = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
      frozen = await saved();
    });
    await t.test("date removal is exact, may be restored, and keeps booked references", async () => {
      assert.equal((await service.deleteSchedule({ productId: product.id, languageCode: "en", specificDate: iso(14), departureLocalTime: "09:00" }, actor.id)).rulesChanged, 1);
      assert.deepEqual(await scheduledLanguageAvailability(db, product.id, date(14)), []);
      assert.equal((await scheduledLanguageAvailability(db, product.id, date(21))).length, 1);
      await service.applyScheduleRule({ productId: product.id, languageCode: "en", specificDates: [iso(14)], departureLocalTimes: ["09:00"] }, actor.id);
      assert.equal((await scheduledLanguageAvailability(db, product.id, date(14))).length, 1);
      const result = await service.deleteSchedule({ productId: product.id, languageCode: "en", specificDate: iso(), departureLocalTime: "09:00" }, actor.id);
      assert.equal(result.retainedCount, 1);
      assert.equal((await scheduledLanguageAvailability(db, product.id, date())).length, 1);
      assert.equal(await saved(), frozen);
    });
    await t.test("invalid requests and a mid-transaction constraint failure roll back all rule changes", async () => {
      await assert.rejects(service.applyScheduleRule({ ...input, departureLocalTimes: ["18:00"] }, actor.id), /configured/);
      await assert.rejects(service.applyScheduleRule({ ...input, specificDates: [iso()] }, actor.id), /without an end date/);
      await assert.rejects(service.applyScheduleRule({ ...input, languageCode: "pl", weekdays: [0, 8] }, actor.id));
      assert.equal((await readUnlimitedGuideRules(db, [product.id])).some((row) => row.languageCode === "pl"), false);
      assert.equal(await saved(), frozen);
    });
    await t.test("clear and a racing reservation serialize; booked history remains intact", async () => {
      const racing = await createBooking(28);
      let ready!: () => void, release!: () => void;
      const locked = new Promise<void>((resolve) => { ready = resolve; });
      const pause = new Promise<void>((resolve) => { release = resolve; });
      const holder = db.$transaction(async (tx) => { await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.products WHERE id=$1::uuid FOR UPDATE`, product.id); ready(); await pause; }, { timeout: 15000 });
      const waiters = async (expected: number) => {
        for (let attempt = 0; attempt < 100; attempt++) {
          const rows = await db.$queryRawUnsafe<{ count: number }[]>("SELECT count(*)::int AS count FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE $1", `%${databaseSchemaSql}."products"%`);
          if (rows[0]!.count >= expected) return;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        throw new Error("Expected Product lock waiters did not arrive.");
      };
      await locked;
      const settle = (promise: Promise<unknown>) => promise.then((value) => ({ ok: true, value }), (error) => ({ ok: false, error }));
      let removal!: ReturnType<typeof settle>, reservation!: ReturnType<typeof settle>;
      try {
        removal = settle(service.deleteSchedule({ productId: product.id, languageCode: "en" }, actor.id));
        await waiters(1); reservation = settle(capacity.reserve(racing.id, actor.id)); await waiters(2);
      } finally { release(); await holder; }
      // Guide assignment is optional: clearing coverage must preserve supported-language
      // reservations, while still serializing configuration changes and keeping history.
      assert.equal((await removal).ok, true); assert.equal((await reservation).ok, true);
      assert.equal(await db.capacityReservation.count({ where: { bookingId: racing.id } }), 1);
      assert.equal((await db.booking.findUniqueOrThrow({ where: { id: racing.id } })).guideAssignmentId, null);
      assert.equal((await readUnlimitedGuideRules(db, [product.id])).length, 0);
      assert.equal(await saved(), frozen);
    });
  } finally { await db.$disconnect(); }
});
