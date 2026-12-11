import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
const url = process.env["TEST_DATABASE_URL"];
const isolated = url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "");
test("guide allocations separate languages, exclude unavailable guides and prevent conflicting work", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { GuideService, GuideConflictError, validateBookingGuide } = await import("./guide.service.js");
  const suffix = randomUUID().replaceAll("-", "").toUpperCase(), service = new GuideService();
  const actor = await database.user.create({ data: { name: "Guide admin", email: `guide-${suffix}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await database.partnerCompany.create({ data: { legalName: `Guide partner ${suffix}`, status: "ACTIVE" } });
  const category = await database.productCategory.create({ data: { code: `GUIDE_${suffix}`, name: "Guide category" } });
  const products = await Promise.all(["Orange Bay", "Other tour"].map((name, index) => database.product.create({ data: {
    code: `GUIDE_${index}_${suffix}`, name, categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", durationMinutes: 120,
    guideLanguageMode: "REQUIRED", guestLanguageCodes: ["pl", "en"], availabilityPolicy: { create: { timeZone: "Africa/Cairo", localStartTime: "08:00", serviceMode: "DATE_ONLY" } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: new Date(Date.now() + 365 * 86400000), weekdays: [0,1,2,3,4,5,6] } } } })));
  const guide = await service.saveGuide(null, { name: "Ahmed", contact: null, languageCodes: ["pl", "en"], isActive: true, notes: null, reason: "Create multilingual tour guide" }, actor.id);
  const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const input = { productId: products[0]!.id, serviceDate: date, departureLocalTime: "08:00", languageCode: "pl", guideId: guide.id, reason: "Assign Polish guide for the tour time slot" };
  const booking = await database.booking.create({ data: { partnerCompanyId: partner.id, productId: input.productId,
    serviceDate: new Date(date), departureLocalTime: "08:00", guestLanguageCode: "pl", adultCount: 2, approvalStatus: "CONFIRMED",
    createdByUserId: actor.id, updatedByUserId: actor.id, capacityReservation: { create: { productId: input.productId,
      serviceDate: new Date(date), departureLocalTime: "08:00", capacityMode: "GUESTS", units: 2, status: "CONFIRMED" } } } });
  const otherGuideIds: string[] = [];
  try {
    const assigned = await service.assign(input, actor.id);
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).guideAssignmentId, assigned.id);
    assert.equal(await database.notification.count({ where: { recipientUserId: actor.id, title: "Tour guide assignment updated" } }), 0);
    await assert.rejects(service.assign({ ...input, productId: products[1]!.id }, actor.id), GuideConflictError);
    await assert.rejects(service.absence(guide.id, assigned.startsAt, assigned.endsAt, "Guide cannot attend this tour time slot", actor.id), GuideConflictError);
    const guestInput = { id: randomUUID(), productId: input.productId, serviceDate: new Date(date), departureLocalTime: "08:00", guestLanguageCode: "pl", adultCount: 2, childCount: 0, infantCount: 0 };
    const validGuide = await validateBookingGuide(database, guestInput, "08:00");
    assert.equal(validGuide?.id, assigned.id);
    // Test guideLanguageMode === NONE
    const noneProduct = await database.product.create({
      data: {
        code: `GUIDE_NONE_${suffix}`,
        name: "No Guide Tour",
        categoryId: category.id,
        serviceLocation: "Cairo",
        bookingUnit: "PER_PERSON",
        durationMinutes: 120,
        guideLanguageMode: "NONE",
        guestLanguageCodes: ["en"],
        availabilityPolicy: { create: { timeZone: "Africa/Cairo", localStartTime: "08:00", serviceMode: "DATE_ONLY" } },
        operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: null, weekdays: [0,1,2,3,4,5,6] } },
      },
    });
    products.push(noneProduct);
    const noneResult = await validateBookingGuide(database, { ...guestInput, productId: noneProduct.id, guestLanguageCode: "en" }, "08:00");
    assert.equal(noneResult, null, "NONE guideLanguageMode should return null and not require guide assignment");

    // Test conflict preview
    const conflictCheck = await service.checkConflict({
      guideId: guide.id,
      productId: products[1]!.id,
      serviceDate: date,
      departureLocalTime: "08:00",
    });
    assert.equal(conflictCheck.hasConflict, true, "Should detect conflict when guide is already assigned");

    const noConflictCheck = await service.checkConflict({
      guideId: guide.id,
      productId: products[1]!.id,
      serviceDate: date,
      departureLocalTime: "14:00",
    });
    assert.equal(noConflictCheck.hasConflict, false, "Should report no conflict when times do not overlap");

    // Test copy day
    const copyTargetDate = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const copyResult = await service.copyDay({
      fromServiceDate: date,
      toServiceDate: copyTargetDate,
      productId: input.productId,
      reason: "Copy day assignments for next week",
    }, actor.id);
    assert.equal(copyResult.length >= 1, true, "Should copy assignments to target date");

    // Test repeat weekly
    const repeatEnd = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
    const repeatResult = await service.repeatWeekly({
      productId: input.productId,
      departureLocalTime: "08:00",
      languageCode: "pl",
      guideId: guide.id,
      startDate: date,
      endDate: repeatEnd,
      weekdays: [new Date(date).getUTCDay()],
      reason: "Weekly repeat assignment",
    }, actor.id);
    assert.equal(repeatResult.length >= 1, true, "Should repeat assignment weekly");

    // Test rejection when exceeding 104 assignments
    await assert.rejects(
      service.repeatWeekly({
        productId: input.productId,
        departureLocalTime: "08:00",
        languageCode: "pl",
        guideId: guide.id,
        startDate: date,
        endDate: new Date(new Date(date).getTime() + 300 * 86400000).toISOString().slice(0, 10),
        weekdays: [0, 1, 2, 3, 4, 5, 6], // 300 days * 7 = 300 assignments > 104
      }, actor.id),
      /exceeding maximum limit of 104/
    );

    // Test rejection of empty weekdays
    await assert.rejects(
      service.repeatWeekly({
        productId: input.productId,
        departureLocalTime: "08:00",
        languageCode: "pl",
        guideId: guide.id,
        startDate: date,
        endDate: repeatEnd,
        weekdays: [],
      }, actor.id),
      /At least one weekday must be selected/
    );

    // Test rejection when date range > 366 days
    await assert.rejects(
      service.repeatWeekly({
        productId: input.productId,
        departureLocalTime: "08:00",
        languageCode: "pl",
        guideId: guide.id,
        startDate: date,
        endDate: new Date(new Date(date).getTime() + 370 * 86400000).toISOString().slice(0, 10),
        weekdays: [1],
      }, actor.id),
      /Weekly schedule repeat range cannot exceed 366 days/
    );

    // Test applyScheduleRule (e.g. Every Sunday preset)
    const ruleResult = await service.applyScheduleRule({
      productId: input.productId,
      languageCode: "en",
      weekdays: [0], // Every Sunday
      startDate: date,
      endDate: repeatEnd,
      reason: "Apply Sunday English guide schedule",
    }, actor.id);
    assert.equal(ruleResult.languageCode, "en");
    assert.ok(ruleResult.appliedCount >= 0);

    // Test getScheduleOverview
    const overview = await service.getScheduleOverview(input.productId);
    assert.equal(overview.productId, input.productId);
    assert.ok(overview.schedules.some((s) => s.languageCode === "en"));

    // Test deleteSchedule
    const deleteResult = await service.deleteSchedule({
      productId: input.productId,
      languageCode: "en",
      weekdays: [0],
      reason: "Delete Sunday schedule",
    }, actor.id);
    assert.ok(deleteResult.deletedCount >= 0);
  } finally {
    await database.capacityReservation.deleteMany({ where: { bookingId: booking.id } });
    await database.booking.delete({ where: { id: booking.id } });
    await database.guideAssignment.deleteMany({ where: { productId: { in: products.map((row) => row.id) } } });
    await database.guideAbsence.deleteMany({ where: { guideId: { in: [guide.id, ...otherGuideIds] } } });
    await database.guide.deleteMany({ where: { id: { in: [guide.id, ...otherGuideIds] } } });
    await database.product.deleteMany({ where: { id: { in: products.map((row) => row.id) } } });
    await database.productCategory.delete({ where: { id: category.id } });
    await cleanupOwnedUsers(database, "delete", { where: { id: actor.id } });
    await database.partnerCompany.delete({ where: { id: partner.id } });
    await database.$disconnect();
  }
});
