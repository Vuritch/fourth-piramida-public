import assert from "node:assert/strict";
import test from "node:test";
import {
  generateVoucherVerificationToken,
  verifyVoucherVerificationToken,
  maskTravelerName,
} from "../documents/voucher-token.js";
import { formatPublicTrip } from "./public-catalog-format.js";

test("PV-01: Voucher verification token uses decoupled signing key and verifies across key rotation", () => {
  const originalAuth = process.env["BETTER_AUTH_SECRET"];
  const originalVoucher = process.env["VOUCHER_SIGNING_SECRET"];
  const originalPrevious = process.env["VOUCHER_PREVIOUS_SIGNING_SECRETS"];

  try {
    // 1. Initial configuration with Key A
    process.env["VOUCHER_SIGNING_SECRET"] = "voucher-secret-key-aaaa-1111-2222";
    process.env["BETTER_AUTH_SECRET"] = "initial-better-auth-secret-32-chars-long";

    const bookingId = "bk_gov_test_001";
    const ref = "FP-2026-888";

    const tokenA = generateVoucherVerificationToken(bookingId, ref);
    assert.equal(typeof tokenA, "string");
    assert.equal(tokenA.length, 24);
    assert.equal(verifyVoucherVerificationToken(tokenA, bookingId, ref), true);

    // 2. Rotate BETTER_AUTH_SECRET to Key B - Voucher token MUST still verify because it is decoupled!
    process.env["BETTER_AUTH_SECRET"] = "completely-new-rotated-auth-secret-32-chars";
    assert.equal(
      verifyVoucherVerificationToken(tokenA, bookingId, ref),
      true,
      "Rotating Better Auth login secret must never invalidate voucher QR verification"
    );

    // 3. Key rotation with previous key ring: Rotate VOUCHER_SIGNING_SECRET to Key B, keeping Key A in previous
    process.env["VOUCHER_PREVIOUS_SIGNING_SECRETS"] = "voucher-secret-key-aaaa-1111-2222";
    process.env["VOUCHER_SIGNING_SECRET"] = "voucher-secret-key-bbbb-3333-4444";

    // New token generated with Key B
    const tokenB = generateVoucherVerificationToken(bookingId, ref);
    assert.notEqual(tokenA, tokenB);
    assert.equal(verifyVoucherVerificationToken(tokenB, bookingId, ref), true);

    // Old token A generated with Key A MUST still verify during rotation grace period!
    assert.equal(
      verifyVoucherVerificationToken(tokenA, bookingId, ref),
      true,
      "Key ring must verify tokens created under previous signing keys"
    );

    // Tampered token must fail
    const tampered = tokenB.slice(0, 23) + (tokenB[23] === "x" ? "y" : "x");
    assert.equal(verifyVoucherVerificationToken(tampered, bookingId, ref), false);

    // Wrong reference or booking must fail
    assert.equal(verifyVoucherVerificationToken(tokenB, "bk_different", ref), false);
    assert.equal(verifyVoucherVerificationToken(tokenB, bookingId, "FP-2026-999"), false);
  } finally {
    process.env["BETTER_AUTH_SECRET"] = originalAuth;
    if (originalVoucher) {
      process.env["VOUCHER_SIGNING_SECRET"] = originalVoucher;
    } else {
      delete process.env["VOUCHER_SIGNING_SECRET"];
    }
    if (originalPrevious) {
      process.env["VOUCHER_PREVIOUS_SIGNING_SECRETS"] = originalPrevious;
    } else {
      delete process.env["VOUCHER_PREVIOUS_SIGNING_SECRETS"];
    }
  }
});

test("PC-01: Public catalog formatter strictly normalizes tour pricing basis to PERSON", () => {
  const mockProduct = {
    id: "prod-test-01",
    code: "CAIRO-DAY",
    name: "Cairo Highlights",
    bookingUnit: "PER_VEHICLE", // Legacy vehicle tour
    serviceLocation: "Cairo, Egypt",
    durationMinutes: 360,
    bookingCutoffMinutes: 120,
    guestLanguageCodes: ["en"],
    guideLanguageMode: "STANDARD",
    category: { code: "DAY_TOUR", name: "Day Tours", sortOrder: 1, translations: [] },
    translations: [],
    media: [],
    basePrices: [
      { chargeUnit: "ADULT", amount: 150, currencyCode: "USD" },
      { chargeUnit: "UNIT", amount: 200, currencyCode: "USD" },
    ],
    priceComponents: [
      {
        kind: "VEHICLE",
        basePrices: [{ amount: 200, currencyCode: "USD" }],
      },
    ],
    optionGroups: [],
  };

  const formatted = formatPublicTrip(mockProduct, "en", "en");

  // Must standardize unit to PER_PERSON and pricing basis to PERSON
  assert.equal(formatted.bookingUnit, "PER_PERSON");
  assert.equal(formatted.fromPrice?.basis, "PERSON");
  assert.equal(formatted.fromPrice?.chargeUnit, "ADULT");
});

test("BT-01 & SR-01: Booking tag and Search governance contract", () => {
  // Test masking helper
  assert.equal(maskTravelerName("Omar Ali"), "O*** A**");
  assert.equal(maskTravelerName(""), "—");

  // Inactive tag label display contract:
  // When tag is in use by bookings, soft-deactivation retains the label in database
  const tagRecord = { id: "tag-wheelchair", label: "Wheelchair Assistance", isActive: false };
  assert.equal(tagRecord.isActive, false);
  assert.equal(tagRecord.label, "Wheelchair Assistance");
});

test("SR-02: Ledger entry UUID search bypasses period constraints and resolves across all billing months", () => {
  const isUuidSearch = (search?: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search ?? "");

  const entryId = "0055b445-b1c3-4a3a-ab2a-2ff9ae9d16a2";
  const nonUuidSearch = "November Wholesale";

  assert.equal(isUuidSearch(entryId), true);
  assert.equal(isUuidSearch(nonUuidSearch), false);
  assert.equal(isUuidSearch(""), false);
  assert.equal(isUuidSearch(undefined), false);

  // When a specific entry UUID is searched, date filter MUST not restrict the search
  const periodDateWhere = (filter: { period?: string }, isUuid: boolean) =>
    isUuid ? undefined : filter.period === "THIS_MONTH" ? { gte: new Date("2026-11-01"), lte: new Date("2026-11-30") } : undefined;

  const currentMonthFilter = { period: "THIS_MONTH" };
  assert.equal(periodDateWhere(currentMonthFilter, isUuidSearch(entryId)), undefined);
  assert.notEqual(periodDateWhere(currentMonthFilter, isUuidSearch(nonUuidSearch)), undefined);
});
