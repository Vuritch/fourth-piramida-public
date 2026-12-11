import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { database as db } from "../../database.js";
import { ProductPartnerSimulationService } from "./product-partner-simulation.service.js";

const url = process.env["TEST_DATABASE_URL"] || process.env["DATABASE_URL"];
const isolated = !!url;

test("product partner simulation calculates eligibility, draft rehearsal and reference prices", {
  skip: !isolated,
}, async (t) => {
  const code = "SIM_" + randomUUID().replaceAll("-", "").toUpperCase().slice(0, 10);
  const now = new Date("2026-11-01T10:00:00.000Z");
  const serviceDate = "2026-11-15";

  // Create actor user
  const actor = await db.user.create({
    data: {
      email: code + "@example.invalid",
      name: "Sim Admin",
      role: "PLATFORM_ADMIN",
    },
  });

  // Create category
  const category = await db.productCategory.create({
    data: {
      code: "CAT_" + code,
      name: "Category " + code,
      isActive: true,
    },
  });

  // Create partners
  const partner = await db.partnerCompany.create({
    data: {
      legalName: code + " Travel Co",
      displayName: code + " Travel",
      status: "ACTIVE",
      preferredSettlementCurrency: "USD",
    },
  });

  const excludedPartner = await db.partnerCompany.create({
    data: {
      legalName: code + " Excluded Co",
      status: "ACTIVE",
      preferredSettlementCurrency: "EUR",
    },
  });

  // Create settlement currency EUR if not present
  await db.settlementCurrency.upsert({
    where: { code: "EUR" },
    update: { isEnabled: true },
    create: { code: "EUR", displayName: "Euro", isEnabled: true },
  });

  // Create FX rate for EUR
  const fxRate = await db.commercialFxRate.create({
    data: {
      currencyCode: "EUR",
      unitsPerUsd: "0.92000000",
      effectiveFrom: new Date("2026-01-01"),
      createdByUserId: actor.id,
    },
  });

  // Create product
  const product = await db.product.create({
    data: {
      code: "PROD_" + code,
      name: "Tour " + code,
      serviceLocation: "Cairo, Egypt",
      status: "PUBLISHED",
      partnerAccessMode: "PUBLIC",
      bookingUnit: "PER_PERSON",
      bookingCutoffMinutes: 120,
      durationMinutes: 180,
      categoryId: category.id,
      guestLanguageCodes: ["en", "de"],
      departureRules: {
        create: {
          localTime: "09:00",
          capacityLimit: 20,
          isActive: true,
          startDate: new Date("2026-01-01"),
          weekdays: [0, 1, 2, 3, 4, 5, 6],
        },
      },
      basePrices: {
        create: [
          { chargeUnit: "ADULT", amount: "100.00", effectiveFrom: new Date("2026-01-01"), createdByUserId: actor.id },
          { chargeUnit: "CHILD", amount: "50.00", effectiveFrom: new Date("2026-01-01"), createdByUserId: actor.id },
        ],
      },
    },
  });

  // Add partner price override for partner
  await db.partnerProductPriceOverride.create({
    data: {
      productId: product.id,
      partnerCompanyId: partner.id,
      chargeUnit: "ADULT",
      amount: "80.00",
      effectiveFrom: new Date("2026-01-01"),
      createdByUserId: actor.id,
    },
  });

  // Add explicit DENY rule for excludedPartner
  await db.productAccessRule.create({
    data: {
      productId: product.id,
      target: "PARTNER",
      partnerCompanyId: excludedPartner.id,
      effect: "DENY",
    },
  });

  t.after(async () => {
    await db.commercialFxRate.delete({ where: { id: fxRate.id } }).catch(() => {});
    await db.partnerProductPriceOverride.deleteMany({ where: { productId: product.id } }).catch(() => {});
    await db.productAccessRule.deleteMany({ where: { productId: product.id } }).catch(() => {});
    await db.productBasePrice.deleteMany({ where: { productId: product.id } }).catch(() => {});
    await db.productDepartureRule.deleteMany({ where: { productId: product.id } }).catch(() => {});
    await db.product.delete({ where: { id: product.id } }).catch(() => {});
    await db.productCategory.delete({ where: { id: category.id } }).catch(() => {});
    await db.partnerCompany.delete({ where: { id: partner.id } }).catch(() => {});
    await db.partnerCompany.delete({ where: { id: excludedPartner.id } }).catch(() => {});
    await db.user.delete({ where: { id: actor.id } }).catch(() => {});
  });

  const service = new ProductPartnerSimulationService();

  // Test 1: Eligible partner gets ALLOWED, contracted override rate ($80.00) vs base ($100.00)
  const res1 = await service.simulate({
    productId: product.id,
    partnerCompanyId: partner.id,
    serviceDate,
    departureLocalTime: "09:00",
    adultCount: 2,
    childCount: 1,
  }, now);

  assert.equal(res1.eligibility.status, "ALLOWED");
  assert.equal(res1.eligibility.isAllowed, true);
  assert.equal(res1.pricing?.isReferenceOnly, false);
  assert.equal(res1.pricing?.finalUsdAmount, "210.00"); // 2 * 80 + 1 * 50 = 210

  const adultLine = res1.pricing?.lines.find((l: any) => l.code === "ADULT");
  assert.ok(adultLine);
  assert.equal(adultLine.source, "PARTNER_OVERRIDE");
  assert.equal(adultLine.amountUsd, "80.00");
  assert.equal(adultLine.baseAmountUsd, "100.00");

  const childLine = res1.pricing?.lines.find((l: any) => l.code === "CHILD");
  assert.ok(childLine);
  assert.equal(childLine.source, "GLOBAL_BASE");
  assert.equal(childLine.amountUsd, "50.00");

  // Test 2: Excluded partner gets DENIED, but reference prices are retained
  const res2 = await service.simulate({
    productId: product.id,
    partnerCompanyId: excludedPartner.id,
    serviceDate,
    departureLocalTime: "09:00",
    adultCount: 1,
    settlementCurrencyCode: "EUR",
  }, now);

  assert.equal(res2.eligibility.status, "DENIED");
  assert.equal(res2.eligibility.isAllowed, false);
  assert.ok(res2.eligibility.reasons.some((r) => r.category === "ACCESS_RULE" && !r.passed));
  assert.equal(res2.pricing?.isReferenceOnly, true);
  assert.equal(res2.pricing?.finalUsdAmount, "100.00");

  // Test 3: Draft rehearsal mode
  await db.product.update({
    where: { id: product.id },
    data: { status: "DRAFT" },
  });

  const res3 = await service.simulate({
    productId: product.id,
    partnerCompanyId: partner.id,
    serviceDate,
    departureLocalTime: "09:00",
    adultCount: 1,
  }, now);

  assert.equal(res3.visibility.productStatus, "DRAFT");
  assert.equal(res3.eligibility.isRehearsal, true);
  assert.ok(res3.rehearsal);
  assert.equal(res3.pricing?.finalUsdAmount, "80.00");
});
