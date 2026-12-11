import assert from "node:assert/strict";
import test from "node:test";

import { ProductEffectivePricingService } from "./product-effective-pricing.service.js";

test("an orphan Partner override cannot substitute for a missing global price", async () => {
  const service = new ProductEffectivePricingService({
    async findProduct() {
      return {
        id: "01995c4a-3e81-7000-8000-000000000001",
        code: "TEST",
        name: "Test product",
        bookingUnit: "PER_GROUP",
        status: "DRAFT",
      };
    },
    async findPartnerCompany() {
      return {
        id: "01995c4a-3e81-7000-8000-000000000002",
        legalName: "Test partner",
        displayName: null,
        status: "ACTIVE",
      };
    },
    async listCurrentBasePrices() { return []; },
    async listCurrentPartnerOverrides() {
      return [{
        id: "01995c4a-3e81-7000-8000-000000000003",
        partnerCompanyId: "01995c4a-3e81-7000-8000-000000000002",
        productId: "01995c4a-3e81-7000-8000-000000000001",
        chargeUnit: "UNIT" as const,
        amount: "90.00",
        currencyCode: "USD" as const,
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      }];
    },
    async listCurrentComponents() {
      return [{
        id: "01995c4a-3e81-7000-8000-000000000004",
        code: "SEDAN",
        label: "Sedan",
        kind: "VEHICLE" as const,
        minGuests: null,
        maxGuests: null,
        baseAmount: null,
        partnerAmount: "80.00",
      }];
    },
  });

  const result = await service.resolve(
    "01995c4a-3e81-7000-8000-000000000001",
    "01995c4a-3e81-7000-8000-000000000002",
  );
  assert.equal(result.prices[0]?.source, "UNCONFIGURED");
  assert.equal(result.componentPrices[0]?.source, "UNCONFIGURED");
  assert.equal(result.componentPrices[0]?.effectivePrice, null);
  assert.equal(result.fullyConfigured, false);
});
