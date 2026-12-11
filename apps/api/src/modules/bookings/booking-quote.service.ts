import { database } from "../../database.js";
import { convertUsdCents, FxConfigurationError } from "../finance/commercial-fx.service.js";
import { evaluatePromotion, usdToCents } from "../catalog/promotion-rule.js";
import { partnerCanBookProduct } from "../catalog/product-partner-access.js";
import { createHash } from "node:crypto";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { extraServiceQuantity, extraPassengerCounts, passengerAgeUnits, passengerCountKey, selectedOptionQuantitiesSchema,
  selectedOptionPassengerQuantitiesSchema, type PassengerQuantities } from "./booking-extra-services.js";
import { extraPriceUnit } from "../catalog/product-extra-services.service.js";
import { frozenPassengerSelections } from "./booking-extra-service-cancellation.js";

export class BookingQuoteConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BookingQuoteConflictError"; }
}

type BookingTx = Pick<typeof database,
  "booking" | "product" | "settlementCurrency" | "commercialFxRate" |
  "promotion" | "promotionRedemption" | "partnerCompany" | "partnerProductPriceOverride" | "bookingCommercialSnapshot" | "bookingCommercialRevision">;
type PriceRow = Readonly<{ id: string; amount: { toFixed(digits: number): string } }>;
type QuoteLine = Readonly<{ kind: "BASE" | "ADDON"; code: string; label: string;
  quantity: number; amountUsd: string; totalUsd: string; baseAmountUsd?: string; baseTotalUsd?: string; source: "GLOBAL_BASE" | "PARTNER_OVERRIDE";
  basePriceId: string; partnerOverrideId: string | null;
  chargeUnit?: string; choiceId?: string; pricingUnit?: string; description?: string | null; configVersion?: number;
  eligibility?: { adults: boolean; children: boolean; infants: boolean };
  unitSettlementAmount?: string; totalSettlementAmount?: string; settlementCurrencyCode?: string }>;

const amount = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
function line(kind: "BASE" | "ADDON", code: string, label: string, quantity: number,
  base: PriceRow | undefined, override: PriceRow | undefined): QuoteLine {
  if (!base) throw new BookingQuoteConflictError(`The ${label} price is not configured.`);
  const chosen = override ?? base;
  const unit = usdToCents(chosen.amount.toFixed(2));
  const total = unit * quantity;
  if (!Number.isSafeInteger(total)) throw new BookingQuoteConflictError("The B2B quote exceeds the supported amount.");
  const baseUnit = usdToCents(base.amount.toFixed(2));
  const baseTotal = baseUnit * quantity;
  return { kind, code, label, quantity, amountUsd: amount(unit), totalUsd: amount(total),
    baseAmountUsd: amount(baseUnit), baseTotalUsd: amount(baseTotal),
    source: override ? "PARTNER_OVERRIDE" : "GLOBAL_BASE",
    basePriceId: base.id, partnerOverrideId: override?.id ?? null };
}

function bookingDateInZone(at: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone,
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const part = (name: string) => parts.find((item) => item.type === name)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export type BookingQuote = Readonly<{
  quoteToken?: string;
  product: Readonly<{ id: string; code: string; name: string; categoryId: string }>;
  lines: readonly QuoteLine[];
  baseUsdAmount: string; addonUsdAmount: string; discountUsdAmount: string; finalUsdAmount: string;
  settlementCurrencyCode: string; settlementAmount: string;
  fx: Readonly<{ rateVersionId: string | null; unitsPerUsd: string; effectiveFrom: string | null }>;
  promotion: Readonly<{ id: string; code: string; discountUsdAmount: string }> | null;
}>;
export type BookingQuoteChanges = Partial<{ productId: string; serviceDate: Date; departureLocalTime: string | null;
  adultCount: number; childCount: number; infantCount: number; selectedOptionChoiceIds: string[];
  selectedOptionQuantities: Record<string, number>;
  selectedOptionPassengerQuantities: PassengerQuantities;
  requestedCapacityUnits: number | null; promotionCode: string | null }>;
export type BookingQuoteInput = Readonly<{
  partnerCompanyId: string; productId: string | null; serviceDate: Date | null;
  adultCount: number; childCount: number; infantCount: number;
  selectedOptionChoiceIds: string[]; requestedCapacityUnits: number | null;
  selectedOptionQuantities?: unknown;
  selectedOptionPassengerQuantities?: unknown;
  settlementCurrencyCode: string | null; promotionCode: string | null;
}>;

export class BookingQuoteService {
  /** A read-only preview uses the same prices and access rules as submission. */
  async preview(input: BookingQuoteInput, scopePartnerCompanyId: string | null): Promise<BookingQuote> {
    if (scopePartnerCompanyId && input.partnerCompanyId !== scopePartnerCompanyId) {
      throw new BookingQuoteConflictError("The booking was not found.");
    }
    return database.$transaction((tx) => this.calculateInput(tx, input, new Date()),
      { isolationLevel: "RepeatableRead" });
  }

  async quote(bookingId: string, scopePartnerCompanyId: string | null): Promise<BookingQuote> {
    return this.calculate(database, bookingId, scopePartnerCompanyId, new Date());
  }

  async calculate(tx: BookingTx, bookingId: string, scopePartnerCompanyId: string | null,
    now: Date, changes: BookingQuoteChanges = {}): Promise<BookingQuote> {
    const storedBooking = await tx.booking.findFirst({
      where: { id: bookingId,
        ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
    });
    if (!storedBooking) throw new BookingQuoteConflictError("The booking was not found.");
    const booking = { ...storedBooking, ...changes };
    let consumedLines: QuoteLine[] = [];
    let consumedParticipants: PassengerQuantities = {};
    if (storedBooking.consumedOptionChoiceIds.length) {
      const commercial = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
      const details = effectiveCommercialSnapshot(commercial)?.details as { lines?: QuoteLine[] } | undefined;
      consumedLines = (details?.lines ?? []).filter(item => item.choiceId && storedBooking.consumedOptionChoiceIds.includes(item.choiceId));
      consumedParticipants = frozenPassengerSelections(details, storedBooking, storedBooking.selectedOptionPassengerQuantities, storedBooking.consumedOptionChoiceIds);
      if (storedBooking.consumedOptionChoiceIds.some(id => !consumedLines.some(line => line.choiceId === id))) throw new BookingQuoteConflictError("A consumed extra service has no accepted price. Ask Admin to review it.");
    }
    const preserveAccess = !["DRAFT", "CHANGES_REQUESTED"].includes(storedBooking.approvalStatus) &&
      storedBooking.productId === booking.productId && storedBooking.serviceDate?.getTime() === booking.serviceDate?.getTime();
    return this.calculateInput(tx, booking, now, consumedLines, consumedParticipants, preserveAccess);
  }

  async calculateSimulationQuote(tx: BookingTx, booking: BookingQuoteInput, now: Date,
    options: { bypassPublishCheck?: boolean; bypassAccessCheck?: boolean } = {}): Promise<BookingQuote> {
    return this.calculateInput(tx, booking, now, [], {}, options.bypassAccessCheck ?? false, options.bypassPublishCheck ?? false);
  }

  private async calculateInput(tx: BookingTx, booking: BookingQuoteInput, now: Date, consumedLines: QuoteLine[] = [], consumedParticipants: PassengerQuantities = {}, preserveAccess = false, bypassPublishCheck = false): Promise<BookingQuote> {
    if (!booking.productId || !booking.serviceDate || !booking.settlementCurrencyCode ||
      booking.adultCount + booking.childCount + booking.infantCount < 1) {
      throw new BookingQuoteConflictError("Choose a product, service date, settlement currency, and at least one guest.");
    }
    const product = await tx.product.findUnique({ where: { id: booking.productId },
      include: {
        availabilityPolicy: { select: { timeZone: true } },
        basePrices: { where: { effectiveTo: null, effectiveFrom: { lte: now } } },
        priceComponents: { where: { isActive: true }, orderBy: { id: "asc" }, include: {
          basePrices: { where: { effectiveTo: null, effectiveFrom: { lte: now } } },
          partnerOverrides: { where: { partnerCompanyId: booking.partnerCompanyId,
            effectiveTo: null, effectiveFrom: { lte: now } } },
        } },
        optionGroups: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], include: {
          choices: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], include: {
            basePrices: { where: { effectiveTo: null, effectiveFrom: { lte: now } } },
            partnerOverrides: { where: { partnerCompanyId: booking.partnerCompanyId,
              effectiveTo: null, effectiveFrom: { lte: now } } },
          } },
        } },
      } });
    if (!product || (!bypassPublishCheck && product.status !== "PUBLISHED")) throw new BookingQuoteConflictError("The product is not published.");
    if (!preserveAccess && !await partnerCanBookProduct(product.id, booking.partnerCompanyId, booking.serviceDate, tx)) {
      throw new BookingQuoteConflictError("This partner does not have tour access on the selected service date.");
    }
    const [partner, legacyOverrides, currency] = await Promise.all([
      tx.partnerCompany.findUnique({ where: { id: booking.partnerCompanyId }, select: { status: true } }),
      tx.partnerProductPriceOverride.findMany({ where: { productId: product.id,
        partnerCompanyId: booking.partnerCompanyId, effectiveTo: null, effectiveFrom: { lte: now } } }),
      tx.settlementCurrency.findUnique({ where: { code: booking.settlementCurrencyCode } }),
    ]);
    if (partner?.status !== "ACTIVE") throw new BookingQuoteConflictError("The Partner company is not active.");
    if (!currency?.isEnabled) throw new BookingQuoteConflictError("The settlement currency is not enabled.");

    const guests = booking.adultCount + booking.childCount + booking.infantCount;
    const capacityUnits = booking.requestedCapacityUnits;
    const lines: QuoteLine[] = [];
    if (product.priceComponents.length) {
      for (const component of product.priceComponents) {
        let quantity = 1;
        if (component.kind === "PERSON") quantity = guests;
        if (component.kind === "VEHICLE") {
          if (!capacityUnits) throw new BookingQuoteConflictError("Choose the vehicle quantity for this product.");
          quantity = capacityUnits;
        }
        if (component.kind === "GUEST_RANGE" && (guests < (component.minGuests ?? 0) ||
          guests > (component.maxGuests ?? Number.MAX_SAFE_INTEGER))) continue;
        lines.push({ ...line("BASE", component.code, component.label, quantity,
          component.basePrices[0], component.partnerOverrides[0]), chargeUnit: component.kind });
      }
      if (!lines.length) throw new BookingQuoteConflictError("No product price applies to this group size.");
    } else {
      const quantities = product.bookingUnit === "PER_PERSON" || product.bookingUnit === "MIXED"
        ? [["ADULT", booking.adultCount], ["CHILD", booking.childCount], ["INFANT", booking.infantCount]] as const
        : [["UNIT", product.bookingUnit === "PER_VEHICLE" ? capacityUnits ?? 0 : 1]] as const;
      for (const [unit, quantity] of quantities) {
        if (quantity === 0 && unit !== "UNIT") continue;
        if (quantity < 1) throw new BookingQuoteConflictError("Choose the vehicle quantity for this product.");
        lines.push({ ...line("BASE", unit, unit.toLowerCase(), quantity,
          product.basePrices.find((price) => price.chargeUnit === unit),
          legacyOverrides.find((price) => price.chargeUnit === unit)), chargeUnit: unit });
      }
    }

    const selected = new Set(booking.selectedOptionChoiceIds);
    if (selected.size !== booking.selectedOptionChoiceIds.length) {
      throw new BookingQuoteConflictError("Each option choice can be selected only once.");
    }
    const quantities = selectedOptionQuantitiesSchema.safeParse(booking.selectedOptionQuantities ?? {});
    if (!quantities.success || Object.keys(quantities.data).some(id => !selected.has(id)))
      throw new BookingQuoteConflictError("Extra-service quantities must belong to selected services and be positive whole numbers.");
    const pendingQuantities = new Set(Object.keys(quantities.data));
    const passengerQuantities = selectedOptionPassengerQuantitiesSchema.safeParse(booking.selectedOptionPassengerQuantities ?? {});
    if (!passengerQuantities.success || Object.keys(passengerQuantities.data).some(id => !selected.has(id)))
      throw new BookingQuoteConflictError("Enter valid guest quantities for selected extra services.");
    const pendingPassengers = new Set(Object.keys(passengerQuantities.data));
    for (const id of new Set(consumedLines.map(line => line.choiceId!))) {
      if (!selected.has(id)) throw new BookingQuoteConflictError("A consumed extra service cannot be removed by a Booking amendment.");
      const ageLines = consumedLines.filter(line => line.choiceId === id && line.pricingUnit === "PER_PASSENGER");
      if (ageLines.length && booking.selectedOptionPassengerQuantities != null) {
        const selectedCounts = passengerQuantities.data[id];
        const expected = consumedParticipants[id];
        if (!selectedCounts || !expected || passengerAgeUnits.some(age => selectedCounts[passengerCountKey[age]] !== expected[passengerCountKey[age]]))
          throw new BookingQuoteConflictError("A consumed extra-service quantity cannot change.");
      }
      pendingPassengers.delete(id);
    }
    for (const frozen of consumedLines) {
      if (frozen.pricingUnit === "PER_UNIT" && quantities.data[frozen.choiceId!] !== frozen.quantity)
        throw new BookingQuoteConflictError("A consumed extra-service quantity cannot change.");
      pendingQuantities.delete(frozen.choiceId!); lines.push(frozen);
    }
    for (const frozen of consumedLines) selected.delete(frozen.choiceId!);
    for (const group of product.optionGroups) {
      const chosen = group.choices.filter((choice) => selected.has(choice.id));
      if (group.isRequired && chosen.length === 0) throw new BookingQuoteConflictError(`Choose an option in ${group.label}.`);
      if (group.selectionMode === "SINGLE" && chosen.length > 1) throw new BookingQuoteConflictError(`Choose only one option in ${group.label}.`);
      for (const choice of chosen) {
        selected.delete(choice.id);
        if (choice.extraPricingUnit !== null) {
          const isAgePricedBooking = choice.extraPricingUnit === "PER_BOOKING" && choice.basePrices.some(p => ["ADULT", "CHILD", "INFANT", "PERSON"].includes(p.unit));
          if (choice.extraPricingUnit === "PER_PASSENGER" || isAgePricedBooking) {
            if (!choice.partnerSelectable) throw new BookingQuoteConflictError("This extra service is not available for Partner bookings.");
            let participants: { adultCount: number; childCount: number; infantCount: number };
            if (isAgePricedBooking) {
              participants = {
                adultCount: choice.eligibleAdults ? booking.adultCount : 0,
                childCount: choice.eligibleChildren ? booking.childCount : 0,
                infantCount: choice.eligibleInfants ? booking.infantCount : 0,
              };
            } else {
              if (quantities.data[choice.id] !== undefined) throw new BookingQuoteConflictError("Use age quantities for passenger-priced extras.");
              const legacyDefault = !passengerQuantities.data[choice.id] && choice.basePrices.length === 1 && choice.basePrices[0]?.unit === "PERSON";
              try { participants = extraPassengerCounts(choice, booking, booking.selectedOptionPassengerQuantities === null || legacyDefault ? null : booking.selectedOptionPassengerQuantities ?? {}); }
              catch (error) { throw new BookingQuoteConflictError(error instanceof Error ? error.message : "Invalid extra-service participants."); }
              pendingPassengers.delete(choice.id);
              if (legacyDefault && choice.basePrices.length === 1 && choice.basePrices[0]?.unit === "PERSON") {
                lines.push({ ...line("ADDON", `${group.code}:${choice.code}:PERSON`, choice.label,
                  participants.adultCount + participants.childCount + participants.infantCount, choice.basePrices[0], choice.partnerOverrides.find(p => p.unit === "PERSON")),
                  choiceId: choice.id, pricingUnit: choice.extraPricingUnit, description: choice.description, configVersion: choice.extraConfigVersion,
                  eligibility: { adults: choice.eligibleAdults, children: choice.eligibleChildren, infants: choice.eligibleInfants } });
                continue;
              }
            }
            for (const age of passengerAgeUnits) {
              const quantity = participants[passengerCountKey[age]];
              if (!quantity) continue;
              const base = choice.basePrices.find(p => p.unit === age) ?? choice.basePrices.find(p => p.unit === "PERSON");
              const override = choice.partnerOverrides.find(p => p.unit === age) ?? choice.partnerOverrides.find(p => p.unit === "PERSON");
              lines.push({ ...line("ADDON", `${group.code}:${choice.code}:${age}`, choice.label, quantity, base, override),
                choiceId: choice.id, chargeUnit: age, pricingUnit: choice.extraPricingUnit, description: choice.description, configVersion: choice.extraConfigVersion,
                eligibility: { adults: choice.eligibleAdults, children: choice.eligibleChildren, infants: choice.eligibleInfants } });
            }
            if (participants.adultCount + participants.childCount + participants.infantCount === 0) {
              const base = choice.basePrices[0];
              lines.push({ ...line("ADDON", `${group.code}:${choice.code}:PERSON`, choice.label, 0, base, undefined), choiceId: choice.id,
                pricingUnit: choice.extraPricingUnit, eligibility: { adults: choice.eligibleAdults, children: choice.eligibleChildren, infants: choice.eligibleInfants } });
            }
            continue;
          }
          let quantity: number;
          try { quantity = extraServiceQuantity(choice, booking, quantities.data); }
          catch (error) { throw new BookingQuoteConflictError(error instanceof Error ? error.message : "Invalid extra-service quantity."); }
          if (choice.extraPricingUnit === "PER_UNIT") pendingQuantities.delete(choice.id);
          const unit = extraPriceUnit(choice.extraPricingUnit);
          if (choice.basePrices.length !== 1 || choice.basePrices[0]?.unit !== unit)
            throw new BookingQuoteConflictError("The extra-service price is not configured consistently. Ask Admin to review it.");
          lines.push({ ...line("ADDON", `${group.code}:${choice.code}:${unit}`, choice.label, quantity,
            choice.basePrices[0], choice.partnerOverrides.find(price => price.unit === unit)), choiceId: choice.id,
            pricingUnit: choice.extraPricingUnit, description: choice.description, configVersion: choice.extraConfigVersion,
            eligibility: { adults: choice.eligibleAdults, children: choice.eligibleChildren, infants: choice.eligibleInfants } });
          continue;
        }
        if (choice.isIncluded) continue;
        for (const base of choice.basePrices) {
          const quantity = base.unit === "ADULT" ? booking.adultCount :
            base.unit === "CHILD" ? booking.childCount :
            base.unit === "INFANT" ? booking.infantCount :
            base.unit === "PERSON" ? guests :
            base.unit === "VEHICLE" ? capacityUnits ?? 0 : 1;
          if (quantity === 0 && base.unit === "VEHICLE") {
            throw new BookingQuoteConflictError("Choose a vehicle quantity for this option.");
          }
          if (quantity) lines.push(line("ADDON", `${group.code}:${choice.code}:${base.unit}`,
            `${group.label}: ${choice.label}`, quantity, base,
            choice.partnerOverrides.find((price) => price.unit === base.unit)));
        }
        if (!choice.basePrices.length) throw new BookingQuoteConflictError(`The ${choice.label} option has no price.`);
      }
    }
    if (selected.size) throw new BookingQuoteConflictError("A selected option is not active for this product.");
    if (pendingQuantities.size) throw new BookingQuoteConflictError("Only per-unit extra services accept a chosen quantity.");
    if (pendingPassengers.size) throw new BookingQuoteConflictError("Only passenger-priced extra services accept age quantities.");
    const sum = (kind: QuoteLine["kind"]) => lines.filter((item) => item.kind === kind)
      .reduce((total, item) => total + usdToCents(item.totalUsd), 0);
    const baseCents = sum("BASE");
    const addonCents = sum("ADDON");
    if (!Number.isSafeInteger(baseCents + addonCents) || baseCents + addonCents > 99999999999999) {
      throw new BookingQuoteConflictError("The B2B quote exceeds the supported amount.");
    }

    let promotion: BookingQuote["promotion"] = null;
    let discountCents = 0;
    if (booking.promotionCode) {
      const rule = await tx.promotion.findUnique({ where: { code: booking.promotionCode },
        include: { products: true, categories: true } });
      if (!rule) throw new BookingQuoteConflictError("The promotion code does not exist.");
      const [globalUses, partnerUses] = await Promise.all([
        tx.promotionRedemption.count({ where: { promotionId: rule.id } }),
        tx.promotionRedemption.count({ where: { promotionId: rule.id, partnerCompanyId: booking.partnerCompanyId } }),
      ]);
      const serviceDate = booking.serviceDate.toISOString().slice(0, 10);
      const result = evaluatePromotion({ code: rule.code, discountKind: rule.discountKind,
        discountValue: rule.discountValue.toFixed(2), currencyCode: "USD", validFrom: rule.validFrom,
        validTo: rule.validTo, serviceFrom: rule.serviceFrom?.toISOString().slice(0, 10) ?? null,
        serviceTo: rule.serviceTo?.toISOString().slice(0, 10) ?? null,
        minB2BAmount: rule.minB2BAmount?.toFixed(2) ?? null,
        minPassengerCount: rule.minPassengerCount, earlyBookingMinDays: rule.earlyBookingMinDays,
        usageLimit: rule.usageLimit, partnerUsageLimit: rule.partnerUsageLimit,
        allowStacking: rule.allowStacking, appliesToAddons: rule.appliesToAddons,
        isEnabled: rule.isEnabled, productIds: rule.products.map((item) => item.productId),
        categoryIds: rule.categories.map((item) => item.categoryId) },
      { bookingAt: now, bookingLocalDate: bookingDateInZone(now, product.availabilityPolicy?.timeZone ?? "Africa/Cairo"),
        serviceDate, productId: product.id, categoryId: product.categoryId,
        baseB2BCents: baseCents, addonB2BCents: addonCents, passengerCount: guests,
        globalUses, partnerUses, existingPromotionCount: 0, existingPromotionsAllowStacking: true,
        currencyCode: "USD" });
      if (!result.eligible) throw new BookingQuoteConflictError(`Promotion is unavailable: ${result.reasons.join(", ")}.`);
      discountCents = result.discountCents;
      promotion = { id: rule.id, code: rule.code, discountUsdAmount: amount(discountCents) };
    }
    const finalCents = baseCents + addonCents - discountCents;
    const rate = booking.settlementCurrencyCode === "USD" ? null :
      await tx.commercialFxRate.findFirst({ where: { currencyCode: booking.settlementCurrencyCode,
        effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
      orderBy: { effectiveFrom: "desc" } });
    if (booking.settlementCurrencyCode !== "USD" && !rate) {
      throw new BookingQuoteConflictError("There is no current commercial FX rate for this settlement currency.");
    }
    const unitsPerUsd = rate?.unitsPerUsd.toFixed(8) ?? "1.00000000";
    let converted: number;
    try { converted = convertUsdCents(finalCents, unitsPerUsd); }
    catch (error) {
      if (error instanceof FxConfigurationError) throw new BookingQuoteConflictError(error.message);
      throw error;
    }
    const result = { travelerCounts: { adultCount: booking.adultCount, childCount: booking.childCount, infantCount: booking.infantCount }, product: { id: product.id, code: product.code, name: product.name, categoryId: product.categoryId },
      lines: lines.map(item => ({ ...item, settlementCurrencyCode: booking.settlementCurrencyCode!,
        unitSettlementAmount: amount(convertUsdCents(usdToCents(item.amountUsd), unitsPerUsd)),
        totalSettlementAmount: amount(convertUsdCents(usdToCents(item.totalUsd), unitsPerUsd)) })), baseUsdAmount: amount(baseCents), addonUsdAmount: amount(addonCents),
      discountUsdAmount: amount(discountCents), finalUsdAmount: amount(finalCents),
      settlementCurrencyCode: booking.settlementCurrencyCode, settlementAmount: amount(converted),
      fx: { rateVersionId: rate?.id ?? null, unitsPerUsd,
        effectiveFrom: rate?.effectiveFrom.toISOString() ?? null }, promotion };
    // Bind material prices/versions/eligibility and context; never use a client price as authority.
    const quoteToken = createHash("sha256").update(JSON.stringify({ partnerCompanyId: booking.partnerCompanyId,
      serviceDate: booking.serviceDate.toISOString(), adultCount: booking.adultCount, childCount: booking.childCount, infantCount: booking.infantCount,
      result })).digest("hex");
    return { ...result, quoteToken };
  }
}
