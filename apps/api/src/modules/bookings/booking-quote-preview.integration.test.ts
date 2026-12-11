import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));

test("unsaved price previews are scoped, use partner and option prices, and leave bookings and history untouched",
  { skip: !isolated }, async () => {
    process.env["DATABASE_URL"] = url!;
    const { database } = await import("../../database.js");
    const { BookingQuoteService } = await import("./booking-quote.service.js");
    const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
    const suffix = randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
    const pricing = new BookingQuoteService();
    const lifecycle = new BookingLifecycleService();
    try {
      const admin = await database.user.create({ data: { name: "Preview reviewer", email: `preview-${suffix}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
      const partner = await database.partnerCompany.create({ data: { legalName: `Preview ${suffix}`, status: "ACTIVE" } });
      const other = await database.partnerCompany.create({ data: { legalName: `Preview other ${suffix}`, status: "ACTIVE" } });
      const category = await database.productCategory.create({ data: { code: `PREVIEW_${suffix}`, name: "Preview" } });
      const product = await database.product.create({ data: { code: `PREVIEW_${suffix}`, name: "Preview tour", categoryId: category.id,
        serviceLocation: "Cairo", durationMinutes: 120, bookingUnit: "PER_PERSON", status: "PUBLISHED" } });
      await database.productBasePrice.create({ data: { productId: product.id, chargeUnit: "ADULT", amount: "50.00", createdByUserId: admin.id } });
      await database.partnerProductPriceOverride.create({ data: { productId: product.id, partnerCompanyId: partner.id, chargeUnit: "ADULT", amount: "40.00", createdByUserId: admin.id } });
      const group = await database.productOptionGroup.create({ data: { productId: product.id, code: "TRANSFER", label: "Transfer", isRequired: true, selectionMode: "SINGLE" } });
      const choice = await database.productOptionChoice.create({ data: { groupId: group.id, code: "PRIVATE", label: "Private transfer" } });
      await database.productOptionBasePrice.create({ data: { choiceId: choice.id, unit: "BOOKING", amount: "15.00", createdByUserId: admin.id } });
      const serviceDate = new Date(`${new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)}T00:00:00Z`);
      await database.productAvailabilityPolicy.create({ data: { productId: product.id, serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED", defaultCapacity: null } });
      await database.productOperatingSeason.create({ data: { productId: product.id, startDate: new Date(Date.now() - 86400000), endDate: new Date(Date.now() + 365 * 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } });
      await database.settlementCurrency.upsert({ where: { code: "USD" }, update: { isEnabled: true }, create: { code: "USD", displayName: "US dollar", isEnabled: true } });
      const input = { partnerCompanyId: partner.id, productId: product.id, serviceDate, adultCount: 2, childCount: 0, infantCount: 0,
        settlementCurrencyCode: "USD", requestedCapacityUnits: 1, selectedOptionChoiceIds: [choice.id], promotionCode: null };
      const count = () => database.booking.count({ where: { partnerCompanyId: partner.id } });
      assert.equal(await count(), 0);
      const preview = await pricing.preview(input, partner.id);
      assert.equal(preview.baseUsdAmount, "80.00"); assert.equal(preview.addonUsdAmount, "15.00"); assert.equal(preview.finalUsdAmount, "95.00");
      assert.equal(preview.lines[0]?.source, "PARTNER_OVERRIDE");
      assert.deepEqual(await pricing.preview(input, null), preview);
      assert.equal((await pricing.preview({ ...input, partnerCompanyId: other.id }, other.id)).finalUsdAmount, "115.00");
      await assert.rejects(pricing.preview(input, other.id), /not found/);
      await assert.rejects(pricing.preview({ ...input, selectedOptionChoiceIds: [] }, partner.id), /Choose an option/);
      await assert.rejects(pricing.preview({ ...input, selectedOptionChoiceIds: [randomUUID()] }, partner.id), /Choose an option/);
      assert.equal(await count(), 0);
      const booking = await database.booking.create({ data: { ...input, leadGuestName: "Preview guest", leadGuestPhone: "+201234567890",
        businessRulesVersion: 2, pickupHotelName: "Preview hotel", createdByUserId: admin.id, updatedByUserId: admin.id } });
      const submitted = await lifecycle.submit(booking.id, partner.id, booking.version, false, admin.id);
      assert.equal((await lifecycle.quote(booking.id, partner.id)).finalUsdAmount, preview.finalUsdAmount);
      const requested = await lifecycle.requestChanges(booking.id, admin.id, "Please add the third traveler and correct the pickup hotel", ["SERVICE", "PICKUP"]);
      const changed = await database.booking.update({ where: { id: booking.id }, data: { adultCount: 3, version: { increment: 1 } } });
      const countsBefore = { events: await database.bookingLifecycleEvent.count({ where: { bookingId: booking.id } }),
        revisions: await database.bookingCommercialRevision.count({ where: { bookingId: booking.id } }),
        hold: JSON.stringify(await database.capacityReservation.findUnique({ where: { bookingId: booking.id } })) };
      const updatedPreview = await pricing.preview({ ...input, adultCount: 3 }, partner.id);
      assert.equal(updatedPreview.finalUsdAmount, "135.00");
      assert.equal((await lifecycle.quote(booking.id, partner.id)).finalUsdAmount, "135.00", "changes requested must not reuse the old submitted price");
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).version, changed.version);
      assert.equal(await database.bookingLifecycleEvent.count({ where: { bookingId: booking.id } }), countsBefore.events);
      assert.equal(await database.bookingCommercialRevision.count({ where: { bookingId: booking.id } }), countsBefore.revisions);
      assert.equal(JSON.stringify(await database.capacityReservation.findUnique({ where: { bookingId: booking.id } })), countsBefore.hold);
      const page = await lifecycle.unifiedPage(partner.id, null, 25, {});
      assert.deepEqual(page.drafts.find((row) => row.id === booking.id)?.changeRequest, { toStatus: "CHANGES_REQUESTED", reason: "Please add the third traveler and correct the pickup hotel", affectedSections: ["SERVICE", "PICKUP"] });
      await assert.rejects(lifecycle.changeRequest(booking.id, other.id), /not found/i);
      assert.equal((await lifecycle.unifiedPage(other.id, null, 25, {})).drafts.length, 0);
      const resubmitted = await lifecycle.submit(booking.id, partner.id, changed.version, false, admin.id);
      assert.equal(resubmitted.approvalStatus, "RESUBMITTED"); assert.equal(resubmitted.officialReference, submitted.officialReference);
      assert.equal((await lifecycle.quote(booking.id, partner.id)).finalUsdAmount, updatedPreview.finalUsdAmount);
      await lifecycle.confirm(booking.id, admin.id);
      const frozen = JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: booking.id } }));
      assert.equal((await pricing.preview({ ...input, adultCount: 4 }, partner.id)).finalUsdAmount, "175.00");
      assert.equal(JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: booking.id } })), frozen);
      assert.equal((await lifecycle.quote(booking.id, partner.id)).finalUsdAmount.toString(), "135");
      assert.equal(requested.approvalStatus, "CHANGES_REQUESTED");
      await database.product.update({ where: { id: product.id }, data: { partnerAccessMode: "RESTRICTED" } });
      await assert.rejects(pricing.preview(input, partner.id), /does not have tour access/);
    } finally { await database.$disconnect(); }
  });
