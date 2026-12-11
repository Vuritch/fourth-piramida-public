import fs from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { database as db, databaseSchemaSql as s } from "../database.js";
import { withShowcaseFinanceFixture } from "./showcase-finance-fixture.js";
import { localDateTimeToUtc } from "../modules/catalog/product-availability.service.js";
import { evaluateBookingRequirements } from "../modules/bookings/booking-requirements.service.js";

type Row = Record<string, any>;
const copy = (v: unknown): Row => JSON.parse(JSON.stringify(v));
const days = (v: Date, n: number) => new Date(v.getTime() + n * 86400000);
const cash = (n: number) => (Math.round(n) / 100).toFixed(2);
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const now = new Date();
const months = Array.from({ length: 10 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 1 + i, 1));
  return date.toISOString().slice(0, 7);
});
export async function seedMassiveVolume(dir: string) {
  if (await db.administrativeAuditEvent.findFirst({ where: { action: "MASSIVE_VOLUME_COMPLETED" } })) throw Error("Volume is already complete. Existing fixture edits are preserved.");
  const admin = await db.user.findUniqueOrThrow({ where: { email: "test@gmail.com" } });
  const partners = await db.user.findMany({ where: { role: "PARTNER_ADMIN" }, orderBy: { email: "asc" } });
  if (partners.length !== 3) throw Error("Expected exactly three Partner logins.");
  const core = partners.map(p => ({ id: p.partnerCompanyId!, actorId: p.id, email: p.email, core: true }));
  const active: typeof core = [];
  const statuses = ["ACTIVE", "ACTIVE", "ACTIVE", "DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "SUSPENDED", "REJECTED", "ARCHIVED"] as const;
  const places = [["Egypt", "Hurghada"], ["Germany", "Berlin"], ["Poland", "Warsaw"], ["United Kingdom", "London"], ["France", "Paris"], ["Saudi Arabia", "Riyadh"], ["Switzerland", "Zurich"], ["Italy", "Rome"]];
  const prefixes = ["Amber", "Atlas", "Azure", "Cedar", "Coral", "Delta", "Falcon", "Horizon", "Jasmine", "Lotus", "Meridian", "Nile", "Palm", "Pearl", "Sahara", "Sunrise", "Vista", "Zenith"];
  const companies = await db.$transaction(async tx => {
    const rows = [];
    for (let i = 0; i < 117; i++) {
      const place = places[i % places.length]!;
      const p = await tx.partnerCompany.create({ data: { legalName: `${prefixes[i % prefixes.length]} Demonstration Travel ${String(i + 1).padStart(3, "0")}`, displayName: `${prefixes[i % prefixes.length]} Demo ${String(i + 1).padStart(3, "0")}`, status: statuses[i % statuses.length]!, country: place[0]!, city: place[1]!, businessType: ["Travel agency", "Tour operator", "Destination management", "Hotel concierge"][i % 4]!, contactName: `Fictional Operations ${i + 1}`, contactEmail: `agency${i + 1}@example.test`, contactPhone: `+201099${String(i).padStart(6, "0")}`, preferredSettlementCurrency: ["USD", "EUR", "GBP", "EGP", "PLN"][i % 5]!, negativeWalletWarningEnabled: i % 2 === 0, createdAt: days(new Date("2026-02-01T12:00:00Z"), i * 2), applicationNotes: "FICTIONAL DEMONSTRATION: partner lifecycle and account management example.", ...(statuses[i % statuses.length] === "ARCHIVED" ? { archivedAt: days(now, -7) } : {}) } });
      if (p.status === "ACTIVE") active.push({ id: p.id, actorId: admin.id, email: p.contactEmail!, core: false });
      rows.push(p);
    }
    return rows;
  }, { timeout: 60000 });
  fs.writeFileSync(path.join(dir, "demo-partners.json"), JSON.stringify({ core, active, companies: companies.map(p => ({ id: p.id, name: p.displayName, status: p.status })) }, null, 2));
  await db.partnerWallet.createMany({ data: [...core, ...active].map(p => ({ partnerCompanyId: p.id })) , skipDuplicates: true });
  const productTemplates = await db.product.findMany({ include: { translations: true, availabilityPolicy: true, operatingSeasons: true, departureRules: true, ageBands: true, documentRequirements: true, exceptionRules: true, basePrices: true, media: true, optionGroups: { include: { choices: { include: { basePrices: true } } } } } });
  await withShowcaseFinanceFixture(async tx => {
    // Expand fictional schedules/prices to cover the full historical fixture window.
    await tx.productOperatingSeason.updateMany({ data: { startDate: new Date("2026-02-01") } });
    await tx.productDepartureRule.updateMany({ data: { startDate: new Date("2026-02-01") } });
    await tx.productBasePrice.updateMany({ data: { effectiveFrom: new Date("2026-02-01") } });
    await tx.commercialFxRate.updateMany({ data: { effectiveFrom: new Date("2026-02-01") } });
    for (let i = 0; i < 180; i++) {
      const p = productTemplates[i % productTemplates.length]!, scalar = copy(p);
      for (const key of ["translations", "availabilityPolicy", "operatingSeasons", "departureRules", "ageBands", "documentRequirements", "exceptionRules", "basePrices", "media", "optionGroups"]) delete scalar[key];
      const id = randomUUID(), groupMap = new Map<string, string>(), choiceMap = new Map<string, string>();
      await tx.product.create({ data: { ...scalar, id, code: `SHOWCASE_${String(i + 1).padStart(3, "0")}`, name: `${p.name} — ${["Classic", "Premium", "Family", "Private", "Sunset", "Explorer"][Math.floor(i / 30) % 6]} ${i + 1}`, createdAt: days(new Date("2026-02-01T10:00:00Z"), i), updatedAt: now } as any });
      if (p.availabilityPolicy) { const r = copy(p.availabilityPolicy); await tx.productAvailabilityPolicy.create({ data: { ...r, productId: id } as any }); }
      for (const [model, key] of [["productTranslation", "translations"], ["productOperatingSeason", "operatingSeasons"], ["productDepartureRule", "departureRules"], ["productAgeBand", "ageBands"], ["productDocumentRequirement", "documentRequirements"], ["productExceptionRule", "exceptionRules"], ["productBasePrice", "basePrices"], ["productMedia", "media"]] as const) {
        const values = (p[key] as Row[]).map(row => ({ ...copy(row), ...(row["id"] ? { id: randomUUID() } : {}), productId: id }));
        if (values.length) await (tx[model] as any).createMany({ data: values });
      }
      for (const g of p.optionGroups) {
        const r = copy(g); delete r["choices"]; const gid = randomUUID(); groupMap.set(g.id, gid);
        await tx.productOptionGroup.create({ data: { ...r, id: gid, productId: id } as any });
        for (const ch of g.choices) {
          const c = copy(ch); delete c["basePrices"]; const cid = randomUUID(); choiceMap.set(ch.id, cid);
          await tx.productOptionChoice.create({ data: { ...c, id: cid, groupId: gid } as any });
          if (ch.basePrices.length) await tx.productOptionBasePrice.createMany({ data: ch.basePrices.map(pr => ({ ...copy(pr), id: randomUUID(), choiceId: cid })) as any });
        }
      }
    }
  });
  console.log(JSON.stringify({ event: "massive_catalog", products: await db.product.count(), partners: await db.partnerCompany.count() }));
  const templates = await db.booking.findMany({ where: { approvalStatus: "CONFIRMED", exceptionStatus: "NONE", commercialSnapshot: { isNot: null }, commercialRevisions: { none: {} }, amendments: { none: {} } }, include: { commercialSnapshot: true, product: { select: { durationMinutes: true } } }, take: 120 });
  if (!templates.length) throw Error("Foundation confirmed templates are required.");
  const rates = await db.commercialFxRate.findMany({ where: { effectiveTo: null } });
  const products = new Map(productTemplates.map(p => [p.id, p]));
  let count = 0;
  const cases: Row[] = [];
  for (const [monthIndex, month] of months.entries()) {
    await withShowcaseFinanceFixture(async tx => {
      for (const [partnerIndex, partner] of [...core, ...active].entries()) {
        const total = partner.core ? 600 : 6;
        const bookings: Row[] = [], snapshots: Row[] = [], reservations: Row[] = [], capacityEvents: Row[] = [], events: Row[] = [], ledger: Row[] = [], collections: Row[] = [], reviews: Row[] = [], messages: Row[] = [];
        for (let i = 0; i < total; i++) {
          const t = templates[(i * 7 + partnerIndex * 3 + monthIndex) % templates.length]!, p = products.get(t.productId!)!, snapshot = t.commercialSnapshot!, b = copy(t);
          delete b["commercialSnapshot"]; delete b["product"];
          const id = randomUUID(), date = `${month}-${String(1 + i % (monthIndex === 9 ? 7 : 27)).padStart(2, "0")}`;
          const time = i % 2 ? "14:00" : "09:00", starts = localDateTimeToUtc(date, time, "Africa/Cairo"), ends = new Date(starts.getTime() + p.durationMinutes! * 60000), created = days(starts, -5), confirmed = days(starts, -3);
          const currency = ["USD", "USD", "EUR", "GBP", "EGP", "PLN"][i % 6]!, rate = rates.find(r => r.currencyCode === currency), units = currency === "USD" ? 1 : Number(rate!.unitsPerUsd), usdMinor = Math.round(Number(snapshot.finalUsdAmount) * 100), localMinor = Math.round(usdMinor * units);
          const fp = i % 5 === 0 ? localMinor : i % 5 === 1 ? Math.round(localMinor * 0.4) : 0;
          const hotel = ["Desert Rose Demo Resort", "Coral Bay Demo Hotel", "Nile Palace Demo Hotel", "Palm Oasis Demo Suites", "Azure Beach Demo Resort", "Royal Sand Demo Residence"][i % 6]!;
          const ref = `DM-${month.replace("-", "")}-${String(partnerIndex + 1).padStart(2, "0")}-${String(i + 1).padStart(4, "0")}`;
          const missing = i % 15 === 0;
          Object.assign(b, { id, officialReference: ref, partnerReference: `DEMO-${partnerIndex + 1}-${month}-${i + 1}`, partnerCompanyId: partner.id, approvalStatus: "CONFIRMED", completionStatus: "COMPLETED", exceptionStatus: "NONE", serviceDate: `${date}T00:00:00.000Z`, departureLocalTime: time, serviceStartsAt: starts, serviceEndsAt: ends, serviceTimingSource: "CONFIRMATION", guideAssignmentId: null, operationalCompletedAt: ends, financialPostedAt: ends, customerCollectionMode: fp ? "FOURTH_PIRAMIDA" : "PARTNER", customerCurrencyCode: currency, settlementCurrencyCode: currency, customerSellingAmount: cash(localMinor + Math.round(localMinor * 0.2)), expectedFpCollectionAmount: fp ? cash(fp) : null, declaredPartnerCollectionAmount: null, pickupHotelName: missing ? null : hotel, roomNumber: missing ? null : `${100 + i % 800}`, pickupLocalTime: "08:15", pickupAssignedById: admin.id, pickupAssignedAt: confirmed, pickupPartnerNote: "Fictional demo: wait in the hotel lobby.", pickupInternalNote: "Demonstration route allocation.", createdAt: created, updatedAt: ends, createdByUserId: partner.actorId, updatedByUserId: admin.id, confirmedAt: confirmed, submittedAt: days(starts, -4), documentClosedAt: ends, documentCleanupDueAt: null, documentCancellationEnabled: false, submittedQuoteToken: null, version: 3, partyRevision: 0, tagIds: [], customTags: ["DEMO", month, fp ? "FP collection" : "Partner collection"], notes: "FICTIONAL TEN-MONTH DEMONSTRATION. No real guests, payments or services.", leadGuestName: `${["Emma Wilson", "Jan Kowalski", "Anna Müller", "ليلى أحمد", "Luca Rossi", "Sofia Martin", "Oliver Reed", "Maya Hassan"][i % 8]} ${monthIndex + 1}-${partnerIndex + 1}-${i + 1}`, leadGuestPhone: `+2010${String(partnerIndex * 10000 + i).padStart(8, "0")}`, leadGuestEmail: `guest.${monthIndex}.${partnerIndex}.${i}@example.test` });
          if (b["selectedOptionPassengerQuantities"] === null) delete b["selectedOptionPassengerQuantities"];
          const detail = copy(snapshot.details); detail["fixture"] = "MASSIVE_DEMO_10_MONTHS";
          detail["serviceTiming"] = { serviceStartsAt: starts.toISOString(), serviceEndsAt: ends.toISOString(), durationMinutes: p.durationMinutes, timeZone: "Africa/Cairo" };
          detail["guideAssignmentId"] = null; detail["settlementCurrencyCode"] = currency; detail["settlementAmount"] = cash(localMinor); detail["fx"] = { ...(detail["fx"] ?? {}), unitsPerUsd: units.toFixed(8), rateVersionId: rate?.id ?? null };
          if (detail["exceptionPolicy"]) detail["exceptionPolicy"].serviceStartsAt = starts.toISOString();
          const requirements = detail["requirements"];
          const evaluated = evaluateBookingRequirements(b as any, requirements, [], []);
          b["missingRequirements"] = evaluated.missing;
          b["readinessStatus"] = evaluated.missing.length ? "NOT_READY" : "READY";
          b["readinessInputRevision"] = 1; b["readinessEvaluatedRevision"] = 1; b["readinessEvaluatedAt"] = ends;
          bookings.push(b);
          snapshots.push({ ...copy(snapshot), bookingId: id, settlementCurrencyCode: currency, settlementAmount: cash(localMinor), fxRateVersionId: rate?.id ?? null, unitsPerUsd: units.toFixed(8), details: detail, confirmedByUserId: admin.id, confirmedAt: confirmed });
          reservations.push({ bookingId: id, productId: p.id, serviceDate: `${date}T00:00:00.000Z`, departureLocalTime: time, capacityMode: "UNLIMITED", units: b["adultCount"] + b["childCount"] + b["infantCount"], status: "CONFIRMED", createdAt: confirmed, updatedAt: confirmed });
          capacityEvents.push({ id: randomUUID(), bookingId: id, status: "CONFIRMED", actorId: admin.id, reason: "New fictional historical capacity snapshot", createdAt: confirmed });
          events.push({ id: randomUUID(), bookingId: id, fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: partner.actorId, reason: "Fictional historical submission", createdAt: days(starts, -4) }, { id: randomUUID(), bookingId: id, fromStatus: "SUBMITTED", toStatus: "CONFIRMED", actorId: admin.id, reason: "Fictional historical confirmation", createdAt: confirmed });
          ledger.push({ id: randomUUID(), partnerCompanyId: partner.id, currencyCode: currency, signedAmount: cash(localMinor), type: "BOOKING_B2B_CHARGE", sourceEntityType: "BOOKING_COMPLETION", sourceEntityId: id, bookingId: id, postedAt: ends, createdAt: ends, origin: "SYSTEM", createdByUserId: admin.id, idempotencyKey: `massive:${id}:charge`, memo: `Fictional ${month} completed tour charge` });
          if (fp) {
            const collectionId = randomUUID();
            collections.push({ id: collectionId, bookingId: id, requestId: randomUUID(), requestHash: hash([id, fp]), recordingSource: "MANUAL", collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", signedAmount: cash(fp), currencyCode: currency, methodCode: "DEMO_CASH", occurredAt: starts, reference: ref, note: "Fictional recorded guest collection", recordedByUserId: admin.id, createdAt: starts });
            ledger.push({ id: randomUUID(), partnerCompanyId: partner.id, currencyCode: currency, signedAmount: cash(-fp), type: "FP_COLLECTION_APPLIED_TO_B2B", sourceEntityType: "BOOKING_CUSTOMER_COLLECTION", sourceEntityId: collectionId, bookingId: id, postedAt: ends, createdAt: new Date(ends.getTime() + 1), origin: "SYSTEM", createdByUserId: admin.id, idempotencyKey: `massive:${id}:collection`, memo: "Fictional guest cash applied to the recognized tour charge" });
          }
          reviews.push({ bookingId: id, status: "RESOLVED", reasonCodes: [], note: "Fictional historical settlement verified.", createdAt: ends, resolvedAt: ends, resolvedByUserId: admin.id });
          if (i % 3 === 0) messages.push({ id: randomUUID(), bookingId: id, visibility: i % 2 ? "INTERNAL" : "SHARED", body: `${ref}: Fictional hotel, pickup and guest-collection coordination.`, createdByUserId: admin.id, createdAt: confirmed });
          if (partner.core && i < 8) cases.push({ partnerId: partner.id, month, reference: ref, bookingId: id, case: fp === localMinor ? "FULL_FP_COLLECTION" : fp ? "PARTIAL_FP_COLLECTION" : "PARTNER_COLLECTION", missingRequirements: evaluated.missing.map((r: Row) => r["key"]) });
        }
        for (const [model, data] of [["booking", bookings], ["bookingCommercialSnapshot", snapshots], ["capacityReservation", reservations], ["capacityReservationEvent", capacityEvents], ["bookingLifecycleEvent", events], ["bookingCustomerCollection", collections], ["bookingFinancialReview", reviews], ["ledgerEntry", ledger], ["businessMessage", messages]] as const) if (data.length) await (tx[model] as any).createMany({ data });
        count += bookings.length;
      }
    });
    console.log(JSON.stringify({ event: "massive_historical_month", month, bookings: count }));
  }
  // Large future lists retain actionable approval states, capacity and frozen quotes.
  await withShowcaseFinanceFixture(async tx => {
    for (const [pi, partner] of core.entries()) {
      const bookings: Row[] = [], snapshots: Row[] = [], reservations: Row[] = [], events: Row[] = [];
      for (let i = 0; i < 1000; i++) {
        const t = templates[(i + pi) % templates.length]!, b = copy(t), id = randomUUID(), service = days(new Date("2026-11-10T00:00:00Z"), i % 75), date = service.toISOString().slice(0, 10), starts = localDateTimeToUtc(date, "09:00", "Africa/Cairo"), ends = new Date(starts.getTime() + t.product!.durationMinutes! * 60000);
        delete b["commercialSnapshot"]; delete b["product"];
        const status = ["CONFIRMED", "CONFIRMED", "SUBMITTED", "UNDER_REVIEW", "CHANGES_REQUESTED", "RESUBMITTED", "REJECTED", "WITHDRAWN", "DRAFT", "CONFIRMED"][i % 10]!, confirmed = status === "CONFIRMED";
        Object.assign(b, { id, officialReference: status === "DRAFT" ? null : `UP-${pi + 1}-${String(i + 1).padStart(5, "0")}`, partnerReference: `UPCOMING-${pi + 1}-${i + 1}`, partnerCompanyId: partner.id, approvalStatus: status, completionStatus: "NOT_READY", exceptionStatus: "NONE", serviceDate: service, departureLocalTime: "09:00", serviceStartsAt: confirmed ? starts : null, serviceEndsAt: confirmed ? ends : null, serviceTimingSource: confirmed ? "CONFIRMATION" : null, confirmedAt: confirmed ? now : null, submittedAt: status === "DRAFT" ? null : now, operationalCompletedAt: null, financialPostedAt: null, documentClosedAt: null, documentCleanupDueAt: null, documentCancellationEnabled: true, guideAssignmentId: null, createdAt: days(now, -(i % 7)), updatedAt: now, createdByUserId: partner.actorId, updatedByUserId: admin.id, pickupHotelName: i % 4 === 0 ? null : "Coral Bay Demonstration Resort", roomNumber: i % 5 === 0 ? null : `${300 + i % 500}`, pickupLocalTime: i % 3 === 0 ? "08:15" : null, pickupAssignedById: i % 3 === 0 ? admin.id : null, pickupAssignedAt: i % 3 === 0 ? now : null, submittedQuoteToken: null, customTags: ["DEMO", "UPCOMING"], notes: "FICTIONAL UPCOMING DEMO: actionable workflow and pagination example.", leadGuestName: `${["Daniel Evans", "Sara Nowak", "أحمد سامي", "Lena Fischer", "Giulia Romano"][i % 5]} Upcoming ${pi + 1}-${i + 1}`, version: confirmed ? 2 : 1 });
        if (b["selectedOptionPassengerQuantities"] === null) delete b["selectedOptionPassengerQuantities"];
        const details = copy(t.commercialSnapshot!.details); details["guideAssignmentId"] = null; details["serviceTiming"] = { serviceStartsAt: starts.toISOString(), serviceEndsAt: ends.toISOString(), durationMinutes: t.product!.durationMinutes, timeZone: "Africa/Cairo" };
        if (details["exceptionPolicy"]) details["exceptionPolicy"].serviceStartsAt = starts.toISOString();
        const evaluated = evaluateBookingRequirements(b as any, details["requirements"], [], []);
        Object.assign(b, { missingRequirements: evaluated.missing, readinessStatus: evaluated.missing.length ? "PENDING" : "READY", readinessInputRevision: 1, readinessEvaluatedRevision: 1, readinessEvaluatedAt: now });
        bookings.push(b);
        if (confirmed) {
          snapshots.push({ ...copy(t.commercialSnapshot), bookingId: id, details, confirmedAt: now });
          reservations.push({ bookingId: id, productId: t.productId, serviceDate: service, departureLocalTime: "09:00", capacityMode: "UNLIMITED", units: b["adultCount"] + b["childCount"] + b["infantCount"], status: "CONFIRMED" });
        }
        if (status !== "DRAFT") events.push({ bookingId: id, fromStatus: "DRAFT", toStatus: status, actorId: admin.id, reason: "New fictional upcoming workflow fixture", createdAt: now });
      }
      await tx.booking.createMany({ data: bookings as any }); await tx.bookingCommercialSnapshot.createMany({ data: snapshots as any }); await tx.capacityReservation.createMany({ data: reservations as any }); await tx.bookingLifecycleEvent.createMany({ data: events as any });
      count += bookings.length;
    }
  });
  await db.$executeRawUnsafe(`SELECT ${s}.rebuild_booking_search_documents($1,NULL)`, s.replaceAll('"', ''));
  fs.writeFileSync(path.join(dir, "booking-case-map.json"), JSON.stringify(cases, null, 2));
  await db.administrativeAuditEvent.create({ data: { actorId: admin.id, category: "SEED", entityType: "LOCAL_DEMO_DATASET", entityId: randomUUID(), action: "MASSIVE_VOLUME_COMPLETED", detail: JSON.stringify({ newBookings: count, months, partners: companies.length + 3, tours: 240 }) } });
  return { newBookings: count, totalBookings: await db.booking.count(), partners: await db.partnerCompany.count(), tours: await db.product.count(), months };
}
