import assert from "node:assert/strict";
import test from "node:test";

import {
  completePartnerProfileSchema,
  registerPartnerSchema,
} from "./partner-registration.schemas.js";
import {
  PartnerRegistrationEmailInUseError,
} from "./partner-registration.service.js";

test("partner registration schema rejects passwords shorter than 12 characters", () => {
  const result = registerPartnerSchema.safeParse({
    legalName: "Valid Company Name",
    contactName: "Valid Administrator",
    contactEmail: "admin@example.com",
    password: "short-pass",
  });

  assert.equal(result.success, false);
});

test("partner registration schema rejects malformed email addresses", () => {
  const result = registerPartnerSchema.safeParse({
    legalName: "Valid Company Name",
    contactName: "Valid Administrator",
    contactEmail: "not-an-email",
    password: "secure-partner-password-123",
  });

  assert.equal(result.success, false);
});

test("partner registration schema rejects empty or 1-character legal names", () => {
  const result = registerPartnerSchema.safeParse({
    legalName: "X",
    contactName: "Valid Administrator",
    contactEmail: "admin@example.com",
    password: "secure-partner-password-123",
  });

  assert.equal(result.success, false);
});

test("partner registration schema accepts complete, valid partner onboarding input", () => {
  const result = registerPartnerSchema.safeParse({
    legalName: "Sunrise Nile Travel S.A.E.",
    displayName: "Sunrise Nile Tours",
    country: "Egypt",
    city: "Cairo",
    businessType: "Tour Operator / Wholesaler",
    website: "https://sunrisenile.com",
    contactName: "Tarek Mansour",
    contactEmail: "tarek@sunrisenile.com",
    contactPhone: "+20 100 123 4567",
    password: "strong-secret-password-12345",
    settlementCurrency: "USD",
    estimatedMonthlyVolume: "50 - 200 guests / month",
    notes: "Specializing in luxury private Nile cruises.",
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.legalName, "Sunrise Nile Travel S.A.E.");
    assert.equal(result.data.displayName, "Sunrise Nile Tours");
    assert.equal(result.data.settlementCurrency, "USD");
    assert.equal(result.data.contactEmail, "tarek@sunrisenile.com");
  }
});

test("PartnerRegistrationEmailInUseError reports duplicate email clearly", () => {
  const error = new PartnerRegistrationEmailInUseError("test@example.com");
  assert.equal(error.name, "PartnerRegistrationEmailInUseError");
  assert.match(error.message, /test@example\.com/);
  assert.match(error.message, /already registered/);
});

test("complete partner profile schema accepts valid data without requiring password", () => {
  const result = completePartnerProfileSchema.safeParse({
    legalName: "Alexandria Coastal Tours Ltd.",
    displayName: "Alexandria Coastal",
    country: "Egypt",
    city: "Alexandria",
    businessType: "Destination Management Company (DMC)",
    website: "https://alexcoastal.com",
    contactName: "Nour El-Din",
    contactPhone: "+20 100 999 8888",
    settlementCurrency: "EUR",
    estimatedMonthlyVolume: "200 - 500 guests / month",
    notes: "Specializing in Mediterranean shore excursions and Cairo day tours.",
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.legalName, "Alexandria Coastal Tours Ltd.");
    assert.equal(result.data.settlementCurrency, "EUR");
    assert.equal(result.data.contactName, "Nour El-Din");
  }
});

test("complete partner profile schema rejects empty or 1-character legal names", () => {
  const result = completePartnerProfileSchema.safeParse({
    legalName: "A",
    settlementCurrency: "USD",
  });

  assert.equal(result.success, false);
});
