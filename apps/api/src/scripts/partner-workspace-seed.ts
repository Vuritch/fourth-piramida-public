import { createHash, randomUUID } from "node:crypto";
import { database } from "../database.js";
import { env } from "../env.js";
import { defaultLanguageCode } from "../modules/localization/default-language.js";
import { BookingDraftService, type BookingDraftInput } from "../modules/bookings/booking-draft.service.js";
import { PrismaBookingDraftRepository } from "../modules/bookings/prisma-booking-draft.repository.js";
import { BookingLifecycleService } from "../modules/bookings/booking-lifecycle.service.js";
import { BookingQuoteService } from "../modules/bookings/booking-quote.service.js";
import { BookingDocumentService } from "../modules/bookings/booking-document.service.js";
import { createBookingDocumentStorage, createFinanceReceiptStorage, createDisputeAttachmentStorage, DocumentStorageNotFoundError } from "../modules/bookings/booking-document-storage.js";
import { protectBookingPassengers } from "../modules/bookings/booking-passengers.js";
import { BookingPickupAssignmentService } from "../modules/bookings/booking-pickup-assignment.service.js";
import { BookingExceptionService } from "../modules/bookings/booking-exception.service.js";
import { ProductExceptionRuleService } from "../modules/bookings/product-exception-rule.service.js";
import { localDateTimeToUtc } from "../modules/catalog/product-availability.service.js";
import { PartnerStatementService } from "../modules/finance/partner-statement.service.js";
import { PartnerPaymentTermsService } from "../modules/finance/partner-payment-terms.service.js";
import { BookingCompletionService } from "../modules/finance/booking-completion.service.js";
import { CustomerCollectionService } from "../modules/finance/customer-collection.service.js";
import { FinanceReceiptService } from "../modules/finance/finance-receipt.service.js";
import { PaymentReminderService } from "../modules/finance/payment-reminder.service.js";
import { BookingAdminCorrectionService } from "../modules/bookings/booking-admin-correction.service.js";
import { calculateBookingSettlement } from "../modules/finance/booking-settlement.js";
import { DisputeService, type DisputeAction } from "../modules/finance/dispute.service.js";

/** Deliberately separate from the disposable-schema seed: this adds fixtures to an existing local account. */
export function assertPartnerWorkspaceSeedAllowed(urlString: string, email: string,
  environment = process.env["NODE_ENV"], acknowledgement = process.env["ALLOW_PARTNER_WORKSPACE_SEED"]) {
  const url = new URL(urlString);
  if (environment === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Partner workspace fixtures require a local non-production database.");
  }
  if (acknowledgement !== "true" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Specify an existing Partner email and set ALLOW_PARTNER_WORKSPACE_SEED=true.");
  }
}

function stableId(value: string): string {
  const hex = createHash("sha256").update(value).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
const cents = (value: string) => {
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
};
const money = (value: bigint) => {
  const abs = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
};

/** A valid one-page PDF with xref offsets, so demo downloads contain usable files. */
export function demoPdf(title: string): Buffer {
  const safe = title.replace(/[^\x20-\x7e]/g, " ").replace(/[\\()]/g, "\\$&");
  const stream = `BT /F1 18 Tf 50 770 Td (${safe}) Tj 0 -35 Td /F1 11 Tf (FICTIONAL DEMO DATA - NOT A REAL TRAVEL OR PAYMENT DOCUMENT) Tj ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let output = "%PDF-1.4\n"; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(output)); output += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(output);
  output += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output);
}

export async function seedPartnerWorkspace(email: string) {
  assertPartnerWorkspaceSeedAllowed(env.DATABASE_URL, email);
  if (env.DOCUMENT_S3_BUCKET) throw new Error("These local fixtures require local document storage; do not seed remote object storage.");
  const user = await database.user.findUnique({ where: { email }, include: { partnerCompany: true } });
  if (user?.role !== "PARTNER_ADMIN" || !user.partnerCompanyId || user.partnerCompany?.status !== "ACTIVE") {
    throw new Error("The existing account must be a Partner admin belonging to an active company.");
  }
  const partnerId = user.partnerCompanyId;
  const admin = await database.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN" }, orderBy: { createdAt: "asc" } });
  const namespace = `partner-workspace-demo:v1:${user.id}`;
  const id = (key: string) => stableId(`${namespace}:${key}`);
  const tag = `DEMO-${email.split("@")[0]!.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 20)}`;
  const code = `DEMO_${createHash("sha256").update(user.id).digest("hex").slice(0, 8).toUpperCase()}`;
  const locale = await defaultLanguageCode();
  const usd = await database.settlementCurrency.findUnique({ where: { code: "USD" } });
  if (!usd?.isEnabled) throw new Error("Enable USD before creating these demonstration scenarios.");
  const category = await database.productCategory.upsert({ where: { id: id("category") }, update: {},
    create: { id: id("category"), code, name: `${tag} practice tours` } });
  // Persist the anchor through the category's first creation date, so reruns do not shift statement periods.
  const anchor = new Date(category.createdAt.toISOString().slice(0, 10) + "T00:00:00Z");
  const date = (days: number) => new Date(anchor.getTime() + days * 86400000);
  const day = (days: number) => date(days).toISOString().slice(0, 10);
  const recordedAt = new Date();
  const marker = async (key: string) => database.administrativeAuditEvent.findUnique({ where: { id: id(`done:${key}`) } });
  const finish = async (key: string) => database.administrativeAuditEvent.upsert({ where: { id: id(`done:${key}`) }, update: {},
    create: { id: id(`done:${key}`), actorId: admin.id, partnerCompanyId: partnerId, category: "PARTNER",
      entityType: "PARTNER_COMPANY", entityId: partnerId, action: "PARTNER_WORKSPACE_DEMO_SEEDED", detail: `${tag}: ${key}; fictional local fixtures.` } });

  const documentStorage = createBookingDocumentStorage();
  const receiptStorage = createFinanceReceiptStorage();
  const disputeStorage = createDisputeAttachmentStorage();
  const documents = new BookingDocumentService(documentStorage);
  const drafts = new BookingDraftService(new PrismaBookingDraftRepository());
  const lifecycle = new BookingLifecycleService();
  const quoteService = new BookingQuoteService();
  const exceptions = new BookingExceptionService();
  const statements = new PartnerStatementService();
  const disputes = new DisputeService(disputeStorage);

  const products = [
    { key: "GROUP", name: `${tag} Cairo discovery — group tour`, unit: "PER_PERSON" as const, location: "Cairo", amount: "100.00" },
    { key: "PERSON", name: `${tag} Red Sea snorkeling — adults and children`, unit: "PER_PERSON" as const, location: "Hurghada", amount: "60.00" },
    { key: "VEHICLE", name: `${tag} airport transfer — private vehicle`, unit: "PER_PERSON" as const, location: "Cairo", amount: "80.00" },
  ];
  for (const product of products) {
    if (await marker(`product:${product.key}`)) continue;
    await database.$transaction(async (tx) => {
      await tx.product.upsert({ where: { id: id(product.key) }, update: {}, create: {
        id: id(product.key), code: `${code}_${product.key}`, name: product.name, categoryId: category.id,
        serviceLocation: product.location, bookingUnit: product.unit, status: "PUBLISHED", publishedAt: recordedAt,
        durationMinutes: product.key === "VEHICLE" ? 90 : 360, passengerNameMode: "OPTIONAL", nationalityMode: "OPTIONAL",
        birthDateMode: "OPTIONAL", identityNumberMode: "OPTIONAL", identityExpiryMode: "OPTIONAL",
        translations: { create: { locale, name: product.name, shortDescription: "Fictional tour for exploring the complete Partner booking workflow.",
          highlights: ["Book your selected tour", "Review your partner price", "Add pickup and traveler details"],
          included: ["Demo guide or driver", "Configured pickup"], notIncluded: ["Personal purchases"],
          pickupInformation: "Hotel pickup. Enter the hotel name and add the room number when available.", cancellationCopy: "Free cancellation at least 24 hours before the tour time slot, including exactly 24 hours. Later cancellation, including non-attendance, requires an admin fee decision." } },
        availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00",
          capacityMode: "UNLIMITED", defaultCapacity: null } },
        operatingSeasons: { create: { startDate: date(-180), endDate: date(365), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
        documentRequirements: { create: { code: "DEMO_VOUCHER", title: "Demo travel voucher", scope: "BOOKING", isRequired: false,
          visibility: "PARTNER_AND_PLATFORM", allowedMimeTypes: ["application/pdf", "image/png", "image/jpeg"], maxSizeBytes: 5 * 1024 * 1024 } },
      } });
      for (const [chargeUnit, amount] of [["ADULT", product.amount], ["CHILD", money(cents(product.amount) / 2n)], ["INFANT", "0.00"]]) {
        await tx.productBasePrice.upsert({ where: { id: id(`price:${product.key}:${chargeUnit}`) }, update: {}, create: {
          id: id(`price:${product.key}:${chargeUnit}`), productId: id(product.key), chargeUnit: chargeUnit as "UNIT" | "ADULT" | "CHILD" | "INFANT",
          amount: amount!, effectiveFrom: date(-180), createdByUserId: admin.id } });
      }
      await tx.productAgeBand.createMany({ data: [
        { id: id(`age:${product.key}:adult`), productId: id(product.key), code: "ADULT", minAgeYears: 12 },
        { id: id(`age:${product.key}:child`), productId: id(product.key), code: "CHILD", minAgeYears: 2, maxAgeYears: 11 },
        { id: id(`age:${product.key}:infant`), productId: id(product.key), code: "INFANT", minAgeYears: 0, maxAgeYears: 1 },
      ], skipDuplicates: true });
      await tx.productOptionGroup.upsert({ where: { id: id(`options:${product.key}`) }, update: {}, create: {
        id: id(`options:${product.key}`), productId: id(product.key), code: "EXTRAS", label: "Demo extras", selectionMode: "MULTI",
        choices: { create: [{ id: id(`option:${product.key}:included`), code: "STANDARD", label: "Standard service", isIncluded: true },
          { id: id(`option:${product.key}:lunch`), code: "LUNCH", label: "Lunch upgrade", basePrices: { create: { unit: "PERSON", amount: "15.00", effectiveFrom: date(-180), createdByUserId: admin.id } } }] } } });
    });
    await new ProductExceptionRuleService().replace(id(product.key), [
      { kind: "CANCELLATION", minimumHoursBeforeService: 24, chargeKind: "NONE", chargeValue: "0.00" },
      { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "PERCENTAGE", chargeValue: "50.00" },
    ], admin.id);
    await finish(`product:${product.key}`);
  }
  // Repair only unchanged old demo defaults. Real tour settings, user edits and
  // confirmed commercial snapshots are never replaced on a seed rerun.
  for (const product of products) {
    const productId = id(product.key);
    await database.$transaction(async (tx) => {
      let count = (await tx.productTranslation.updateMany({ where: { productId,
        pickupInformation: "Choose hotel pickup, meeting point, or a custom location." },
        data: { pickupInformation: "Hotel pickup. Enter the hotel name and add the room number when available." } })).count;
      count += (await tx.productTranslation.updateMany({ where: { productId,
        cancellationCopy: "Demo policy: free cancellation at least 48 hours before service; otherwise 50%. No-show: full charge." },
        data: { cancellationCopy: "Free cancellation at least 24 hours before the tour time slot, including exactly 24 hours. Later cancellation, including non-attendance, requires an admin fee decision." } })).count;
      count += (await tx.productTranslation.updateMany({ where: { productId,
        highlights: { equals: ["Try the eight-step booking flow", "Inspect the confirmed B2B price", "Explore pickup and passenger details"] } },
        data: { highlights: ["Book your selected tour", "Review your partner price", "Add pickup and traveler details"] } })).count;
      count += (await tx.productAvailabilityPolicy.updateMany({ where: { productId,
        capacityMode: product.key === "VEHICLE" ? "VEHICLES" : "GUESTS", defaultCapacity: product.key === "VEHICLE" ? 30 : 100 },
        data: { capacityMode: "UNLIMITED", defaultCapacity: null } })).count;
      if (count) await tx.administrativeAuditEvent.create({ data: { actorId: admin.id, partnerCompanyId: partnerId,
        category: "PRODUCT", entityType: "PRODUCT", entityId: productId, action: "DEMO_DEFAULTS_UPDATED", detail: JSON.stringify({ changedDefaults: count, reason: "Align unchanged fictional demo defaults with current booking rules" }) } });
      return count;
    });
    const rules = await database.productExceptionRule.findMany({ where: { productId } });
    if (rules.length === 2 && rules.every((rule) => rule.adultFeeUsd === null && rule.childFeeUsd === null && rule.infantFeeUsd === null) &&
      rules.some((rule) => rule.kind === "CANCELLATION" && rule.minimumHoursBeforeService === 48 && rule.chargeKind === "NONE" && rule.chargeValue.toFixed(2) === "0.00") &&
      rules.some((rule) => rule.kind === "CANCELLATION" && rule.minimumHoursBeforeService === 0 && rule.chargeKind === "PERCENTAGE" && rule.chargeValue.toFixed(2) === "50.00")) {
      await new ProductExceptionRuleService().replace(productId, rules.map((rule) => ({ kind: rule.kind, minimumHoursBeforeService: rule.minimumHoursBeforeService === 48 ? 24 : rule.minimumHoursBeforeService,
        chargeKind: rule.chargeKind, chargeValue: rule.chargeValue.toFixed(2) })), admin.id);
    }
  }
  await database.paymentMethod.upsert({ where: { code: `${code}_PAYMENT` }, update: {}, create: {
    code: `${code}_PAYMENT`, name: `${tag} sample payment`, forCustomerCollection: true, forPartnerPayment: true,
    forPartnerPayout: true, requiresReference: true, createdByUserId: admin.id } });
  const methodCode = `${code}_PAYMENT`;
  if (!await database.partnerPaymentTermVersion.findFirst({ where: { partnerCompanyId: partnerId } })) {
    await new PartnerPaymentTermsService().set(partnerId, "DAYS_AFTER_COMPLETION", 7, admin.id, `${tag}: seven-day demo payment terms.`);
  }
  await database.promotion.upsert({ where: { id: id("promotion") }, update: {}, create: { id: id("promotion"), code: `${code}_SAVE10`,
    name: `${tag} 10% practice promotion`, discountKind: "PERCENTAGE", discountValue: "10.00", validFrom: date(-180), validTo: date(365),
    isEnabled: true, createdByUserId: admin.id, products: { create: products.map((product) => ({ productId: id(product.key) })) } } });
  await database.partnerProductPriceOverride.upsert({ where: { id: id("vehicle-override") }, update: {}, create: {
    id: id("vehicle-override"), partnerCompanyId: partnerId, productId: id("VEHICLE"), chargeUnit: "UNIT", amount: "70.00",
    effectiveFrom: date(-180), createdByUserId: admin.id } });

  const baseInput = (key: string, offset: number, productKey = "GROUP"): BookingDraftInput => ({
    productId: id(productKey), serviceDate: day(offset), departureLocalTime: null, adultCount: 2, childCount: 0, infantCount: 0,
    passengers: [0, 1].map((ordinal) => ({ ordinal, name: `Demo ${key} traveler ${ordinal + 1}`, nationality: "EG",
      birthDate: "1990-06-15", identityNumber: `DEMO${ordinal}${id(key).replaceAll("-", "").slice(0, 8).toUpperCase()}`, identityExpiry: day(730) })),
    leadGuestName: `Demo ${key.replaceAll("-", " ")} guest`, leadGuestPhone: "+201000000000", leadGuestEmail: "traveler@example.invalid",
    partnerReference: `${tag}-${key.toUpperCase()}`, notes: `FICTIONAL DEMO: ${key}. Use this record to explore Partner features.`,
    customerCollectionMode: "PARTNER", customerCurrencyCode: "USD", customerSellingAmount: "140.00", declaredPartnerCollectionAmount: "140.00", expectedFpCollectionAmount: "0.00",
    settlementCurrencyCode: "USD", pickupHotelName: `${tag} Nile practice hotel`, roomNumber: "405", requestedCapacityUnits: 1,
    selectedOptionChoiceIds: [], promotionCode: null,
  });

  // Historical fixtures are inserted atomically with immutable snapshots and matching postings.
  // They are new fictional rows; no confirmed snapshot or existing ledger entry is edited.
  type HistoricalSpec = { key: string; offset: number; fp: string; partner: string; currency: string;
    transfer?: string; kind?: "PAYMENT" | "PAYOUT"; mode?: "READY" | "REVIEW" | "CANCELLED" };
  const historical = [
    { key: "partner-owes-100", offset: -55, fp: "0.00", partner: "140.00" },
    { key: "split-collection", offset: -50, fp: "60.00", partner: "80.00" },
    { key: "partial-payment", offset: -47, fp: "0.00", partner: "140.00", transfer: "60.00", kind: "PAYMENT" as const },
    { key: "fp-owes-40", offset: -40, fp: "140.00", partner: "0.00" },
    { key: "partial-payout", offset: -35, fp: "140.00", partner: "0.00", transfer: "25.00", kind: "PAYOUT" as const },
    { key: "neutral-settlement", offset: -31, fp: "100.00", partner: "40.00" },
    { key: "customer-outstanding", offset: -26, fp: "0.00", partner: "40.00" },
    { key: "paid-in-full", offset: -19, fp: "0.00", partner: "140.00", transfer: "100.00", kind: "PAYMENT" as const },
    { key: "recent-partner-debt", offset: -10, fp: "0.00", partner: "140.00" },
  ];
  const enabledForeign = await database.settlementCurrency.findMany({ where: { code: { in: ["EUR", "GBP"] }, isEnabled: true } });
  const historicalSpecs: HistoricalSpec[] = [...historical.map((spec) => ({ ...spec, currency: "USD" })),
    ...enabledForeign.map((currency) => ({ key: `${currency.code.toLowerCase()}-debt`, offset: -12, fp: "0.00", partner: "140.00", currency: currency.code })),
    { key: "ready-to-complete", offset: -2, fp: "0.00", partner: "140.00", currency: "USD", mode: "READY" },
    { key: "financial-review", offset: -3, fp: "60.00", partner: "40.00", currency: "USD", mode: "REVIEW" },
    { key: "no-show", offset: -1, fp: "0.00", partner: "0.00", currency: "USD", mode: "CANCELLED" }];
  for (const spec of historicalSpecs) {
    if (await database.booking.findUnique({ where: { id: id(spec.key) } })) continue;
    const receiptKey = `${id(`receipt:${spec.key}`)}.blob`;
    const bytes = demoPdf(`${tag} ${spec.key} receipt`);
    if (spec.partner !== "0.00") {
      try { await receiptStorage.get(receiptKey); } catch (error) {
        if (!(error instanceof DocumentStorageNotFoundError)) throw error;
        await receiptStorage.put(receiptKey, bytes);
      }
    }
    await database.$transaction(async (tx) => {
      const input = baseInput(spec.key, spec.offset);
      const booking = await tx.booking.create({ data: { id: id(spec.key), partnerCompanyId: partnerId, productId: input.productId,
        approvalStatus: "CONFIRMED", completionStatus: spec.mode === "CANCELLED" ? "NOT_READY" : spec.mode ? "READY_TO_COMPLETE" : "COMPLETED",
        ...(!spec.mode ? { operationalCompletedAt: recordedAt, financialPostedAt: recordedAt } : {}),
        officialReference: `DEMO-${id(spec.key).replaceAll("-", "")}`,
        serviceDate: date(spec.offset), adultCount: 1, passengers: protectBookingPassengers((input.passengers ?? []).slice(0, 1)),
        leadGuestName: input.leadGuestName, leadGuestPhone: input.leadGuestPhone, leadGuestEmail: input.leadGuestEmail,
        partnerReference: input.partnerReference, notes: input.notes, customerCurrencyCode: spec.currency, customerSellingAmount: "140.00",
        declaredPartnerCollectionAmount: spec.partner, expectedFpCollectionAmount: spec.fp, settlementCurrencyCode: spec.currency,
        pickupHotelName: "Demo Hotel", pickupLocalTime: "08:30",
        pickupPartnerNote: "Your demo pickup is arranged. Please arrive ten minutes early.",
        submittedAt: date(spec.offset - 3), confirmedAt: date(spec.offset - 2), createdByUserId: user.id, updatedByUserId: admin.id } });
      const quote = await quoteService.calculate(tx, booking.id, partnerId, recordedAt);
      const rules = await tx.productExceptionRule.findMany({ where: { productId: id("GROUP") } });
      await tx.bookingCommercialSnapshot.create({ data: { bookingId: booking.id, baseUsdAmount: quote.baseUsdAmount,
        addonUsdAmount: quote.addonUsdAmount, discountUsdAmount: quote.discountUsdAmount, finalUsdAmount: quote.finalUsdAmount,
        settlementCurrencyCode: spec.currency, settlementAmount: quote.settlementAmount, unitsPerUsd: quote.fx.unitsPerUsd,
        fxRateVersionId: quote.fx.rateVersionId, confirmedByUserId: admin.id, confirmedAt: date(spec.offset - 2),
        details: JSON.parse(JSON.stringify({ ...quote, fixture: tag, exceptionPolicy: {
          serviceStartsAt: localDateTimeToUtc(day(spec.offset), "09:00", "Africa/Cairo").toISOString(),
          rules: rules.map((rule) => ({ kind: rule.kind, minimumHoursBeforeService: rule.minimumHoursBeforeService,
            chargeKind: rule.chargeKind, chargeValue: rule.chargeValue.toFixed(2) })) } })) } });
      await tx.bookingLifecycleEvent.createMany({ data: [
        { bookingId: booking.id, fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: user.id, createdAt: date(spec.offset - 3) },
        { bookingId: booking.id, fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, createdAt: date(spec.offset - 2) },
      ] });
      await tx.capacityReservation.create({ data: { bookingId: booking.id, productId: id("GROUP"), serviceDate: date(spec.offset),
        capacityMode: "GUESTS", units: 2, status: "CONFIRMED", events: { create: [
          { status: "HELD", actorId: user.id, createdAt: date(spec.offset - 3) },
          { status: "CONFIRMED", actorId: admin.id, createdAt: date(spec.offset - 2) },
        ] } } });
      for (const [collector, amount] of [["PARTNER", spec.partner], ["FOURTH_PIRAMIDA", spec.fp]] as const) {
        if (amount === "0.00") continue;
        if (collector === "PARTNER") await tx.financeReceipt.create({ data: { id: id(`receipt:${spec.key}`), partnerCompanyId: partnerId,
          bookingId: booking.id, purpose: "COLLECTION", collector, originalFileName: `${spec.key}-demo-receipt.pdf`, mimeType: "application/pdf",
          byteSize: bytes.length, storageKey: receiptKey, uploadedByUserId: user.id, claimedAt: recordedAt } });
        await tx.bookingCustomerCollection.create({ data: { id: id(`collection:${spec.key}:${collector}`), bookingId: booking.id,
          collector, kind: "PAYMENT", signedAmount: amount, currencyCode: spec.currency, methodCode, occurredAt: date(spec.offset),
          reference: `${tag}-${spec.key}-${collector}`, note: "Fictional actual collection for this demo scenario.",
          receiptStorageKey: collector === "PARTNER" ? receiptKey : null, recordedByUserId: collector === "PARTNER" ? user.id : admin.id } });
      }
      if (spec.mode) return;
      const entitlement = cents(quote.settlementAmount); const fp = cents(spec.fp);
      calculateBookingSettlement({ confirmedB2bEntitlement: { currencyCode: spec.currency, minorUnits: entitlement },
        confirmedCustomerSellingPrice: { currencyCode: spec.currency, minorUnits: 14000n },
        actualCustomerCollectionsReceivedByFp: { currencyCode: spec.currency, minorUnits: fp } });
      const common = { partnerCompanyId: partnerId, currencyCode: spec.currency, sourceEntityType: "BOOKING", sourceEntityId: booking.id,
        bookingId: booking.id, postedAt: date(spec.offset + 1), origin: "SYSTEM" as const, memo: `${tag}: ${spec.key}` };
      await tx.ledgerEntry.create({ data: { ...common, signedAmount: quote.settlementAmount, type: "BOOKING_B2B_CHARGE",
        idempotencyKey: `booking:${booking.id}:completion:b2b` } });
      const applied = fp < entitlement ? fp : entitlement;
      if (applied > 0n) await tx.ledgerEntry.create({ data: { ...common, signedAmount: money(-applied), type: "FP_COLLECTION_APPLIED_TO_B2B",
        idempotencyKey: `booking:${booking.id}:completion:fp-applied` } });
      if (fp > applied) await tx.ledgerEntry.create({ data: { ...common, signedAmount: money(applied - fp), type: "PARTNER_CREDIT",
        idempotencyKey: `booking:${booking.id}:completion:partner-credit` } });
      if (cents(spec.partner) + fp < 14000n) await tx.bookingFinancialReview.create({ data: { bookingId: booking.id,
        status: "RESOLVED", reasonCodes: ["CUSTOMER_OUTSTANDING"], note: "Fictional demo: service delivered; customer balance remains separate from Partner debt.",
        resolvedAt: recordedAt, resolvedByUserId: admin.id } });
      if (spec.transfer && spec.kind) {
        const transfer = await tx.partnerMoneyTransfer.create({ data: { id: id(`transfer:${spec.key}`), partnerCompanyId: partnerId,
          bookingId: booking.id, kind: spec.kind!, amount: spec.transfer, currencyCode: spec.currency, methodCode,
          reference: `${tag}-${spec.key}-TRANSFER`, note: "Fictional allocated Partner settlement transfer.",
          occurredAt: date(spec.offset + 2), recordedByUserId: admin.id } });
        await tx.ledgerEntry.create({ data: { ...common, signedAmount: spec.kind === "PAYMENT" ? money(-cents(spec.transfer)) : spec.transfer,
          type: spec.kind === "PAYMENT" ? "PARTNER_PAYMENT" : "PARTNER_PAYOUT", sourceEntityType: "PARTNER_MONEY_TRANSFER",
          sourceEntityId: transfer.id, postedAt: transfer.occurredAt, origin: "PLATFORM_ADMIN", createdByUserId: admin.id,
          idempotencyKey: `partner-transfer:${transfer.id}` } });
      }
    }, { timeout: 30000 });
  }
  if (!await marker("booking:financial-review")) {
    await new BookingCompletionService().complete(id("financial-review"), admin.id);
    await finish("booking:financial-review");
  }
  if (!await marker("booking:no-show")) {
    if (!await database.bookingExceptionCase.findFirst({ where: { bookingId: id("no-show") } })) {
      const pre = await database.booking.findUniqueOrThrow({ where: { id: id("no-show") }, select: { version: true, serviceStartsAt: true } });
      await exceptions.request(id("no-show"), null, "CANCELLATION", admin.id, "Fictional demo: travelers did not attend the scheduled service.", undefined, pre.serviceStartsAt ?? undefined, undefined, undefined, undefined, undefined, undefined, pre.version);
    }
    const pendingCase = await database.bookingExceptionCase.findFirst({ where: { bookingId: id("no-show"), status: "PENDING" } });
    if (pendingCase) {
      const cur = await database.booking.findUniqueOrThrow({ where: { id: id("no-show") }, select: { version: true } });
      await exceptions.decide(id("no-show"), admin.id, "APPLY", "Fictional cancellation policy charge for Partner demonstration.", null, undefined, { caseId: pendingCase.id, expectedVersion: cur.version });
    }
    await finish("booking:no-show");
  }

  const future = [
    { key: "draft-basic", target: "DRAFT", offset: 14 },
    { key: "draft-family-options", target: "DRAFT", offset: 16, product: "PERSON", family: true, extras: true },
    { key: "draft-hotel-transfer", target: "DRAFT", offset: 18, product: "VEHICLE", hotel: true },
    { key: "draft-promotion", target: "DRAFT", offset: 20, promo: true },
    { key: "submitted", target: "SUBMITTED", offset: 7 },
    { key: "submitted-follow-up", target: "SUBMITTED", offset: 8 },
    { key: "changes-requested", target: "CHANGES_REQUESTED", offset: 9 },
    { key: "resubmitted", target: "RESUBMITTED", offset: 10 },
    { key: "rejected", target: "REJECTED", offset: 11 },
    { key: "confirmed-pickup", target: "CONFIRMED", offset: 2 },
    { key: "confirmed-collect-partner", target: "CONFIRMED", offset: 3 },
    { key: "confirmed-collect-fp", target: "CONFIRMED", offset: 4 },
    { key: "cancellation-pending", target: "PENDING", offset: 12 },
    { key: "cancelled-charge", target: "CANCELLED", offset: 1 },
    { key: "cancelled-waived", target: "WAIVED", offset: 13 },
    { key: "exception-rejected", target: "EXCEPTION_REJECTED", offset: 15 },
  ];
  for (const spec of future) {
    if (await marker(`booking:${spec.key}`)) continue;
    let booking = await database.booking.findFirst({ where: { partnerCompanyId: partnerId, partnerReference: `${tag}-${spec.key.toUpperCase()}` } });
    if (!booking) {
      const productKey = "product" in spec ? spec.product! : "GROUP";
      const input = { ...baseInput(spec.key, spec.offset, productKey),
        ...(["PENDING", "CANCELLED", "WAIVED", "EXCEPTION_REJECTED"].includes(spec.target) ? { serviceDate: (() => {
          const now = new Date(), today = day(0);
          return localDateTimeToUtc(today, "09:00", "Africa/Cairo") > now ? today : day(1);
        })() } : {}),
        ...("hotel" in spec ? { pickupHotelName: "Demo pickup hotel", roomNumber: "405" } : {}),
        ...("family" in spec ? { childCount: 1, infantCount: 1, passengers: [] } : {}),
        ...("extras" in spec ? { selectedOptionChoiceIds: [id(`option:${productKey}:lunch`)], customerSellingAmount: "250.00", declaredPartnerCollectionAmount: "250.00" } : {}),
        ...("promo" in spec ? { promotionCode: `${code}_SAVE10` } : {}),
        ...(spec.key === "confirmed-collect-partner" ? { customerCollectionMode: "PARTNER" as const, declaredPartnerCollectionAmount: "140.00", expectedFpCollectionAmount: "0.00" } : {}),
        ...(spec.key === "confirmed-collect-fp" ? { customerCollectionMode: "FOURTH_PIRAMIDA" as const, declaredPartnerCollectionAmount: "0.00", expectedFpCollectionAmount: "140.00" } : {}) };
      const created = await drafts.create(partnerId, input, user.id);
      booking = await database.booking.findUniqueOrThrow({ where: { id: created.id } });
    }
    if (!await database.bookingDocument.findFirst({ where: { bookingId: booking.id, deletedAt: null } })) {
      await documents.upload({ bookingId: booking.id, scopePartnerCompanyId: partnerId, code: "DEMO_VOUCHER", passengerOrdinal: null,
        fileName: `${spec.key}-demo-voucher.pdf`, declaredMimeType: "application/pdf", bytes: demoPdf(`${tag} ${spec.key} voucher`), actorId: user.id });
    }
    if (spec.target !== "DRAFT" && booking.approvalStatus === "DRAFT") booking = await lifecycle.submit(booking.id, partnerId, booking.version, true, user.id);
    if (["CHANGES_REQUESTED", "RESUBMITTED"].includes(spec.target) && booking.approvalStatus === "SUBMITTED") {
      booking = await lifecycle.requestChanges(booking.id, admin.id, "Demo review: verify the lead guest phone and add the final pickup instructions.", ["GUESTS", "PICKUP"]);
    }
    if (spec.target === "RESUBMITTED" && booking.approvalStatus === "CHANGES_REQUESTED") booking = await lifecycle.submit(booking.id, partnerId, booking.version, true, user.id);
    if (spec.target === "REJECTED" && booking.approvalStatus === "SUBMITTED") booking = await lifecycle.reject(booking.id, admin.id, "Fictional demo rejection: requested service could not be supplied.");
    if (["CONFIRMED", "PENDING", "CANCELLED", "WAIVED", "EXCEPTION_REJECTED"].includes(spec.target) && booking.approvalStatus === "SUBMITTED") {
      booking = (await lifecycle.confirm(booking.id, admin.id)).booking;
    }
    if (spec.key === "confirmed-pickup" && !booking.pickupAssignedAt) {
      await new BookingPickupAssignmentService().assign(booking.id, admin.id, { expectedVersion: booking.version, pickupLocalTime: "08:20",
        pickupPartnerNote: "Please be ready ten minutes early. Look for the demo blue bus.",
        pickupInternalNote: "Fictional internal dispatch note.", reason: "Demo operations assigned pickup instructions." });
    }
    if (spec.key === "confirmed-pickup" && !await database.bookingAdminCorrectionEvent.findFirst({ where: { bookingId: booking.id } })) {
      const latest = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
      await new BookingAdminCorrectionService().correct(booking.id, latest.version, { roomNumber: "406" }, admin.id,
        "Fictional demo: operations corrected the guest room before pickup.");
    }
    if (["confirmed-collect-partner", "confirmed-collect-fp"].includes(spec.key)) {
      const collector = spec.key === "confirmed-collect-partner" ? "PARTNER" as const : "FOURTH_PIRAMIDA" as const;
      const collectionService = new CustomerCollectionService();
      const reference = `${tag}-${spec.key}-PAYMENT`;
      if (!await database.bookingCustomerCollection.findFirst({ where: { bookingId: booking.id, reference } })) {
        const actorId = admin.id;
        const receipt = await new FinanceReceiptService(receiptStorage).uploadCollection({ bookingId: booking.id,
          scopePartnerCompanyId: null, collector, actorId,
          fileName: `${spec.key}-demo-receipt.pdf`, declaredMimeType: "application/pdf", bytes: demoPdf(`${tag} fictional collection receipt`) });
        await collectionService.record({ requestId: randomUUID(), bookingId: booking.id, scopePartnerCompanyId: null,
          collector, kind: "PAYMENT", amount: collector === "PARTNER" ? "100.00" : "60.00", currencyCode: "USD", methodCode,
          occurredAt: recordedAt, reference, note: "Fictional partial customer collection: remaining balance can be recorded manually.", actorId, receiptId: receipt.id });
      }
      if (collector === "PARTNER") {
        const refundReference = `${tag}-${spec.key}-REFUND`;
        let refund = await database.bookingCustomerCollection.findFirst({ where: { bookingId: booking.id, reference: refundReference, kind: "REFUND" } });
        if (!refund) refund = await collectionService.record({ requestId: randomUUID(), bookingId: booking.id, scopePartnerCompanyId: null,
          collector, kind: "REFUND", amount: "20.00", currencyCode: "USD", methodCode, occurredAt: recordedAt,
          reference: refundReference, note: "Fictional refund entry to demonstrate immutable collection corrections.", actorId: admin.id });
        if (!await database.bookingCustomerCollection.findUnique({ where: { reversalOfId: refund.id } })) {
          await collectionService.reverse(refund.id, null, admin.id, "Fictional correction: reverse the demonstration refund entered in error.");
        }
      }
    }
    if (["PENDING", "CANCELLED", "WAIVED", "EXCEPTION_REJECTED"].includes(spec.target)) {
      if (!await database.bookingExceptionCase.findFirst({ where: { bookingId: booking.id } })) {
        const current = await database.booking.findUniqueOrThrow({ where: { id: booking.id }, select: { version: true } });
        await exceptions.request(booking.id, partnerId, "CANCELLATION", user.id, "Fictional demo cancellation: travelers changed their travel plans.",
          undefined, undefined, undefined, undefined, undefined, undefined, undefined, current.version);
      }
      const pendingCase = await database.bookingExceptionCase.findFirst({ where: { bookingId: booking.id, status: "PENDING" } });
      if (spec.target !== "PENDING" && pendingCase) {
        const cur = await database.booking.findUniqueOrThrow({ where: { id: booking.id }, select: { version: true } });
        await exceptions.decide(booking.id, admin.id, spec.target === "WAIVED" ? "WAIVE" : spec.target === "EXCEPTION_REJECTED" ? "REJECT" : "APPLY",
          "Fictional demo decision applying the configured cancellation workflow.", null, undefined, { caseId: pendingCase.id, expectedVersion: cur.version });
      }
    }
    await finish(`booking:${spec.key}`);
  }

  // Prepare all historical ledger movements before issuing any period; never bypass closed-period guards.
  const statementSpecs = [
    { key: "closed", start: -60, end: -44, status: "CLOSED" },
    { key: "disputed", start: -44, end: -29, status: "DISPUTED" },
    { key: "resolved", start: -29, end: -14, status: "RESOLVED" },
    { key: "awaiting-review", start: -14, end: 0, status: "AWAITING_PARTNER_REVIEW" },
  ];
  const statementIds: string[] = [];
  for (const spec of statementSpecs) {
    let statement = await database.partnerStatement.findFirst({ where: { partnerCompanyId: partnerId, currencyCode: "USD",
      periodStart: date(spec.start), periodEnd: date(spec.end), status: { not: "VOIDED" } } });
    if (!statement) {
      const prepared = await statements.prepare({ partnerCompanyId: partnerId, currencyCode: "USD", periodStart: date(spec.start), periodEnd: date(spec.end), actorId: admin.id });
      statement = await database.partnerStatement.findUniqueOrThrow({ where: { id: prepared.id } });
    }
    statementIds.push(statement.id);
    if (!await marker(`statement:${spec.key}`)) {
      if (statement.status === "PREPARED") await statements.transition(statement.id, null, "ISSUE", admin.id, null);
      const current = await database.partnerStatement.findUniqueOrThrow({ where: { id: statement.id } });
      if (["DISPUTED", "RESOLVED"].includes(spec.status) && current.status === "AWAITING_PARTNER_REVIEW") {
        await statements.transition(statement.id, partnerId, "DISPUTE", user.id, "Fictional demo statement review: please explain the settlement lines.");
      }
      if (spec.status === "CLOSED" && current.status === "AWAITING_PARTNER_REVIEW") await statements.transition(statement.id, partnerId, "ACCEPT", user.id, null);
      if (spec.status === "RESOLVED" && (await database.partnerStatement.findUniqueOrThrow({ where: { id: statement.id } })).status === "DISPUTED") {
        await statements.transition(statement.id, null, "RESOLVE", admin.id, "Fictional demo review resolved; calculations and supporting collections have been explained.");
      }
      await finish(`statement:${spec.key}`);
    }
    await database.businessMessage.upsert({ where: { id: id(`statement-message:${spec.key}`) }, update: {}, create: {
      id: id(`statement-message:${spec.key}`), statementId: statement.id, visibility: "SHARED", createdByUserId: admin.id,
      body: `${tag}: this is a fictional ${spec.status.toLowerCase().replaceAll("_", " ")} statement. Open the lines to inspect the ledger calculation.` } });
  }

  const disputeSpecs = [
    { key: "open", booking: "partner-owes-100", action: null },
    { key: "under-review", booking: "split-collection", action: "REVIEW" as DisputeAction },
    { key: "waiting-for-partner", booking: "partial-payment", action: "REQUEST_PARTNER" as DisputeAction },
    { key: "resolved", booking: "fp-owes-40", action: "RESOLVE" as DisputeAction },
    { key: "rejected", booking: "neutral-settlement", action: "REJECT" as DisputeAction },
  ];
  const disputeIds: string[] = [];
  for (const spec of disputeSpecs) {
    const subject = `${tag} ${spec.key.replaceAll("-", " ")} dispute`;
    let dispute = await database.dispute.findFirst({ where: { partnerCompanyId: partnerId, subject } });
    if (!dispute) {
      const opened = await disputes.open({ targetType: "BOOKING", targetId: id(spec.booking), subject,
        reason: "Fictional demo: please explain the collection allocation and the remaining Partner settlement amount.", actorId: user.id, scopePartnerCompanyId: partnerId });
      dispute = await database.dispute.findUniqueOrThrow({ where: { id: opened.id } });
    }
    disputeIds.push(dispute.id);
    if (!await marker(`dispute:${spec.key}`)) {
      if (!await database.disputeAttachment.findFirst({ where: { disputeId: dispute.id } })) await disputes.uploadAttachment({ disputeId: dispute.id,
        scopePartnerCompanyId: partnerId, visibility: "SHARED", fileName: `${spec.key}-demo-evidence.pdf`, declaredMimeType: "application/pdf",
        bytes: demoPdf(`${tag} fictional dispute evidence`), actorId: user.id });
      if (spec.action && dispute.status === "OPEN") await disputes.transition(dispute.id, null, spec.action, admin.id,
        spec.key === "waiting-for-partner" ? "Demo: please add your explanation and supporting evidence, then respond." : "Fictional demo review decision; inspect the event history for this case.");
      await finish(`dispute:${spec.key}`);
    }
    await database.businessMessage.upsert({ where: { id: id(`dispute-message:${spec.key}`) }, update: {}, create: {
      id: id(`dispute-message:${spec.key}`), disputeId: dispute.id, visibility: "SHARED", body: "Fictional shared message: the supporting evidence is available in the attachments section.", createdByUserId: admin.id } });
  }
  const bookingRows = await database.booking.findMany({ where: { partnerCompanyId: partnerId, partnerReference: { startsWith: `${tag}-` } },
    select: { id: true, partnerReference: true, officialReference: true, approvalStatus: true, completionStatus: true, exceptionStatus: true, serviceDate: true }, orderBy: { partnerReference: "asc" } });
  for (const booking of bookingRows) {
    await database.businessMessage.upsert({ where: { id: id(`message:${booking.id}`) }, update: {}, create: { id: id(`message:${booking.id}`),
      bookingId: booking.id, visibility: "SHARED", createdByUserId: admin.id, body: `${tag}: inspect this scenario's status, collection summary, documents, and event history. These are fictional practice records.` } });
  }
  const notices = [
    ...bookingRows.map((booking, index) => ({ key: booking.id, category: index % 3 === 0 ? "PICKUP" : index % 3 === 1 ? "BOOKING" : "FINANCE",
      title: `${tag}: ${booking.partnerReference}`, body: "Open this fictional booking scenario to explore its available actions.", sourceEntityType: "BOOKING", sourceEntityId: booking.id,
      deepLink: `/partner/bookings?${["DRAFT", "CHANGES_REQUESTED"].includes(booking.approvalStatus) ? "draftId" : "bookingId"}=${booking.id}` })),
    ...statementIds.map((statementId) => ({ key: statementId, category: "STATEMENT", title: `${tag}: statement ready to inspect`,
      body: "Review the fictional statement and its matching immutable ledger lines.", sourceEntityType: "STATEMENT", sourceEntityId: statementId, deepLink: `/partner/statements?statementId=${statementId}` })),
    ...disputeIds.map((disputeId) => ({ key: disputeId, category: "DISPUTE", title: `${tag}: dispute example`,
      body: "Inspect the fictional dispute timeline, shared messages, and downloadable evidence.", sourceEntityType: "DISPUTE", sourceEntityId: disputeId, deepLink: `/partner/disputes?disputeId=${disputeId}` })),
    ...["EXCEPTION", "BOOKING", "MESSAGE"].map((category) => ({ key: category, category, title: `${tag}: ${category.toLowerCase()} example`,
      body: "Explore the fictional cancellation, hotel pickup, or shared booking conversation from this scenario.", sourceEntityType: "BOOKING",
      sourceEntityId: bookingRows.find((booking) => booking.partnerReference?.endsWith("-CONFIRMED-PICKUP"))!.id, deepLink: "/partner/bookings" })),
  ];
  for (const [index, notice] of notices.entries()) await database.notification.upsert({ where: { id: id(`notice:${notice.key}`) }, update: {}, create: {
    id: id(`notice:${notice.key}`), recipientUserId: user.id, category: notice.category, title: notice.title.slice(0, 200), body: notice.body,
    deepLink: notice.deepLink, sourceEntityType: notice.sourceEntityType, sourceEntityId: notice.sourceEntityId,
    priority: index % 5 === 0 ? "HIGH" : "NORMAL", readAt: index % 4 === 0 ? recordedAt : null, archivedAt: index % 11 === 0 ? recordedAt : null } });

  await new PaymentReminderService().run(new Date(), partnerId);
  return { email, partnerCompanyId: partnerId, prefix: tag, products: products.map((product) => ({ id: id(product.key), name: product.name })),
    promotionCode: `${code}_SAVE10`, bookings: bookingRows, statements: await statements.list(partnerId, true),
    disputes: await disputes.list(partnerId), dues: await new PartnerPaymentTermsService().dues(partnerId),
    notifications: await database.notification.count({ where: { recipientUserId: user.id } }), rerunnable: true };
}
