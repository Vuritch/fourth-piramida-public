import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { canonicalLanguageCode, uiMessageId, legacyTourTimeSlotSources, tourTimeSlotAliases, normalizeTourTimeSlotTranslation } from "@fourth-piramida/localization";
import QRCode from "qrcode";
import { env } from "../../env.js";
import { database } from "../../database.js";
import { paymentInstructions } from "../finance/payment-instructions.js";
import { LocalizationService } from "../localization/localization.service.js";
import { effectiveCommercialSnapshot } from "../bookings/booking-commercial-snapshot.js";
import { PartnerStatementService, PartnerStatementNotFoundError } from "../finance/partner-statement.service.js";
import { documentAssets, renderDocumentPdf, PdfUnavailableError } from "./pdf-renderer.js";
import { voucherHtml, statementHtml, documentTranslator, documentLabelSources, type VoucherDocument, type StatementDocument, type DocumentLocale } from "./document-template.js";
import { DocumentDownloadStore } from "./document-download-store.js";
import { generateVoucherVerificationToken } from "./voucher-token.js";

export class DocumentAccessError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export class BookingVersionSupersededError extends DocumentAccessError {
  constructor(readonly expectedVersion: number, readonly actualVersion: number) {
    super(409, `Booking version ${expectedVersion} has been superseded by version ${actualVersion}.`);
    this.name = "BookingVersionSupersededError";
  }
}
const localization = new LocalizationService();
const statements = new PartnerStatementService();
const downloads = new DocumentDownloadStore();
const activeDocumentRenders = new Map<string, Promise<Buffer>>();

function renderForDownload(actorId: string, scope: string | null, kind: string, id: string, html: string, reference: string) {
  const hash = createHash("sha256").update(html).digest("hex");
  const key = JSON.stringify([actorId, scope, kind, id, hash]);
  const existing = activeDocumentRenders.get(key);
  if (existing) return existing;
  const render = renderDocumentPdf(html, reference);
  activeDocumentRenders.set(key, render);
  const clear = () => { activeDocumentRenders.delete(key); };
  void render.then(clear, clear);
  return render;
}
const cleanupDownloads = setInterval(() => { void downloads.pruneExpired().catch(() => {}); }, 60000);
cleanupDownloads.unref();
export function closePreparedDocumentDownloads() { clearInterval(cleanupDownloads); }
function object(value: unknown): Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function text(value: unknown): string | null { return typeof value === "string" && value.trim() ? value.trim() : null; }
export async function pdfLocale(requested: unknown, userId: string | null = null): Promise<DocumentLocale> {
  let code: string | null = null;
  if (requested !== undefined) {
    try { if (typeof requested !== "string") throw new Error(); code = canonicalLanguageCode(requested); }
    catch { throw new DocumentAccessError(400, "Choose an enabled document language."); }
    if (!(await localization.languages()).some((language) => language.isEnabled && language.code === code)) {
      throw new DocumentAccessError(400, "Choose an enabled document language.");
    }
  }
  const isUuid = typeof userId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);
  const locale = await localization.bootstrap(code, isUuid ? userId : null);
  // The interface catalog merges default-language fallback copy. Document labels need
  // the selected language's own overrides so English fallbacks cannot hide Polish/Arabic defaults.
  const labels = await database.uiTranslation.findMany({ where: { languageCode: locale.locale,
    key: { in: documentLabelSources.flatMap(source => [source, ...legacyTourTimeSlotSources(source)]).map(uiMessageId) } }, select: { key: true, value: true } });
  const timeSlotLabels = new Set(documentLabelSources.filter(source => legacyTourTimeSlotSources(source).length).map(uiMessageId));
  const labelMessages = Object.fromEntries(labels.map(label => [label.key, timeSlotLabels.has(label.key) ? normalizeTourTimeSlotTranslation(label.value) : label.value]));
  for (const [legacy, canonical] of Object.entries(tourTimeSlotAliases)) {
    const value = labelMessages[uiMessageId(legacy)];
    if (value && !labelMessages[uiMessageId(canonical)]) labelMessages[uiMessageId(canonical)] = normalizeTourTimeSlotTranslation(value);
  }
  return { ...locale, labelMessages };
}
export async function bookingVoucherDocument(bookingId: string, partnerCompanyId: string | null, locale: DocumentLocale, txClient?: unknown, expectedVersion?: number): Promise<VoucherDocument> {
  const findBooking = async (tx: typeof database) => tx.booking.findFirst({ where: { id: bookingId, ...(partnerCompanyId ? { partnerCompanyId } : {}) },
    select: { officialReference: true, approvalStatus: true, completionStatus: true, exceptionStatus: true,
      serviceDate: true, departureLocalTime: true, serviceStartsAt: true, leadGuestName: true, adultCount: true, childCount: true,
      infantCount: true, pickupHotelName: true, roomNumber: true, pickupLocalTime: true, pickupPartnerNote: true, pickupAssignedAt: true,
      pickupNeedsReconfirmation: true,
      passengers: true, version: true, selectedOptionPassengerQuantities: true, consumedOptionChoiceIds: true,
      partnerCompany: { select: { legalName: true, displayName: true, contactPhone: true } },
      commercialSnapshot: { select: { details: true } },
      commercialRevisions: {
        ...(expectedVersion !== undefined ? { where: { bookingVersion: { lte: expectedVersion } } } : {}),
        orderBy: { bookingVersion: "desc" as const },
        take: 1,
        select: { details: true, bookingVersion: true },
      },
    } });
  const booking = txClient && typeof txClient === "object" && "booking" in txClient
    ? await findBooking(txClient as typeof database)
    : await database.$transaction((tx) => findBooking(tx as typeof database), { isolationLevel: "RepeatableRead" });
  if (!booking) throw new DocumentAccessError(404, "The booking was not found.");
  if (expectedVersion !== undefined && booking.version !== expectedVersion) {
    throw new BookingVersionSupersededError(expectedVersion, booking.version);
  }
  const snapshot = effectiveCommercialSnapshot(booking);
  if (booking.approvalStatus !== "CONFIRMED" || !snapshot || !booking.officialReference || !booking.serviceDate) {
    throw new DocumentAccessError(409, "A voucher is available after the booking is confirmed.");
  }
  const details = object(snapshot.details), content = object(details["customerInformation"]), timing = object(details["serviceTiming"]);
  const translations = Array.isArray(content["translations"]) ? content["translations"].map(object) : [];
  const translation = translations.find((item) => item["locale"] === locale.locale) ?? translations.find((item) => item["locale"] === locale.locale.split("-")[0]);
  const sourceTranslation = translations.find((item) => item["locale"] === content["sourceLocale"]) ?? translations.find((item) => item["name"] === content["title"]);
  const partnerNote = booking.pickupNeedsReconfirmation ? null : text(booking.pickupPartnerNote);
  const instructions = [text(translation?.["pickupInformation"]) ?? text(sourceTranslation?.["pickupInformation"]), partnerNote].filter(Boolean).join("\n\n");
  let timeZone = text(timing["timeZone"]) ?? "Africa/Cairo";
  try { new Intl.DateTimeFormat(locale.locale, { timeZone }).format(); } catch { timeZone = "Africa/Cairo"; }
  const startTime = booking.departureLocalTime ?? (booking.serviceStartsAt ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(booking.serviceStartsAt) : null);
  let qrSvg: string | null = null;
  if (booking.officialReference) {
    try {
      const token = generateVoucherVerificationToken(bookingId, booking.officialReference);
      const verifyUrl = `${env.WEB_ORIGIN || "https://fourth-piramida.local"}/verify/voucher?ref=${encodeURIComponent(booking.officialReference)}&token=${encodeURIComponent(token)}`;
      qrSvg = await QRCode.toString(verifyUrl, {
        type: "svg",
        margin: 1,
        color: { dark: "#102f4b", light: "#ffffff" },
      });
    } catch {
      qrSvg = null;
    }
  }
  const rawPassengers = Array.isArray(booking.passengers) ? (booking.passengers as Record<string, unknown>[]) : [];
  const passengers: { name: string; ageGroup?: string }[] = [];
  for (const p of rawPassengers) {
    const name = text(p["name"]);
    if (!name) continue;
    const ageGroup = text(p["ageGroup"]) ?? (typeof p["ageYears"] === "number" ? `${p["ageYears"]} ${documentTranslator(locale)("years")}` : undefined);
    if (ageGroup !== undefined) {
      passengers.push({ name, ageGroup });
    } else {
      passengers.push({ name });
    }
  }

  const participantCounts = frozenPassengerSelections(details, booking, booking.selectedOptionPassengerQuantities, booking.consumedOptionChoiceIds);
  const extras = (Array.isArray(content["extras"]) ? content["extras"].filter((value): value is string => typeof value === "string") : []).flatMap(label => {
    const service = Array.isArray(content["extraServices"]) ? content["extraServices"].map(object).find(row => row["displayLabel"] === label) : null;
    const counts = service && typeof service["id"] === "string" ? participantCounts[service["id"]] : null;
    if (!counts) return [label];
    const ages = [["AD", counts.adultCount], ["CH", counts.childCount], ["INF", counts.infantCount]] as const;
    const suffix = ages.filter(([, count]) => count > 0).map(([age, count]) => `${count} ${age}`).join(" · ");
    return suffix ? [`${label} (${suffix})`] : [];
  });
  const pickupArranged = Boolean(
    booking.pickupLocalTime &&
    /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(booking.pickupLocalTime) &&
    !booking.pickupNeedsReconfirmation
  );

  return { reference: booking.officialReference, version: booking.version, generatedAt: new Date(),
    title: text(translation?.["name"]) ?? text(content["title"]) ?? text(object(details["product"])["name"]) ?? booking.officialReference,
    status: booking.exceptionStatus === "CANCELLED" ? "CANCELLED" : booking.exceptionStatus === "NO_SHOW" ? "NO_SHOW" : booking.completionStatus === "COMPLETED" ? "COMPLETED" : "CONFIRMED",
    serviceDate: booking.serviceDate, startTime, timeZone, guestName: booking.leadGuestName ?? "—",
    adults: booking.adultCount, children: booking.childCount, infants: booking.infantCount, hotel: booking.pickupHotelName,
    roomNumber: booking.roomNumber, pickupTime: pickupArranged ? booking.pickupLocalTime : null, pickupArranged,
    pickupAssignedAt: booking.pickupNeedsReconfirmation ? null : booking.pickupAssignedAt,
    pickupNeedsReconfirmation: Boolean(booking.pickupNeedsReconfirmation),
    pickupNote: partnerNote, location: text(content["location"]), instructions: instructions || null,
    extras,
    agency: booking.partnerCompany.displayName ?? booking.partnerCompany.legalName, agencyPhone: booking.partnerCompany.contactPhone,
    passengers: passengers.length ? passengers : undefined,
    qrSvg };
}
export async function renderVoucherPdfBytes(bookingId: string, preferredLocale = "en", expectedVersion?: number, txClient?: unknown): Promise<{ bytes: Uint8Array; filename: string } | null> {
  try {
    let locale: DocumentLocale;
    try {
      locale = await pdfLocale(preferredLocale, "system");
    } catch {
      locale = await pdfLocale("en", "system");
    }
    const document = await bookingVoucherDocument(bookingId, null, locale, txClient, expectedVersion);
    const html = voucherHtml(document, locale, documentAssets());
    const bytes = await renderDocumentPdf(html, document.reference);
    const filename = `Voucher-${document.reference.replace(/[^a-zA-Z0-9-]/g, "_")}.pdf`;
    return { bytes, filename };
  } catch (error) {
    if (error instanceof BookingVersionSupersededError) {
      throw error;
    }
    return null;
  }
}
export function syntheticVoucherDocument(): VoucherDocument {
  return {
    reference: "TEST-VOUCHER",
    version: 1,
    generatedAt: new Date(),
    title: "TEST — Booking voucher",
    status: "CONFIRMED",
    serviceDate: new Date("2026-10-25T07:30:00.000Z"),
    startTime: "07:30",
    timeZone: "Africa/Cairo",
    guestName: "Test traveler",
    adults: 2,
    children: 1,
    infants: 0,
    hotel: "Test pickup location",
    pickupTime: "07:00",
    location: "Test destination",
    instructions: "TEST DOCUMENT — For delivery testing only. This voucher cannot be used for travel.",
    extras: [],
    agency: "Test agency",
    agencyPhone: null,
    qrSvg: null,
  };
}
export async function renderSyntheticVoucherPdfBytes(preferredLocale = "en"): Promise<{ bytes: Uint8Array; filename: string } | null> {
  try {
    let locale: DocumentLocale;
    try {
      locale = await pdfLocale(preferredLocale, "system");
    } catch {
      locale = {
        locale: "en",
        direction: "ltr",
        messages: {},
        labelMessages: {},
        templates: [],
      };
    }
    const document = syntheticVoucherDocument();
    const html = voucherHtml(document, locale, documentAssets());
    const bytes = await renderDocumentPdf(html, document.reference);
    const filename = "TEST-Booking-Voucher.pdf";
    return { bytes, filename };
  } catch {
    return null;
  }
}
export async function statementDocument(statementId: string, partnerCompanyId: string | null): Promise<StatementDocument> {
  const statement = await database.$transaction((tx) => statements.detail(statementId, partnerCompanyId, tx), { isolationLevel: "RepeatableRead" });
  if (statement.lines.length > 10000) throw new DocumentAccessError(409, "This statement is too large for a PDF. Use the CSV export.");
  const [company, bookings] = await Promise.all([
    database.partnerCompany.findUniqueOrThrow({
      where: { id: statement.partnerCompanyId },
      select: {
        legalName: true,
        displayName: true,
        contactName: true,
        contactEmail: true,
        contactPhone: true,
        country: true,
        city: true,
        businessType: true,
      },
    }),
    database.booking.findMany({
      where: {
        partnerCompanyId: statement.partnerCompanyId,
        id: { in: [...new Set(statement.lines.flatMap((line) => line.bookingId ? [line.bookingId] : []))] },
      },
      select: {
        id: true,
        officialReference: true,
        serviceDate: true,
        leadGuestName: true,
        adultCount: true,
        childCount: true,
        infantCount: true,
        pickupHotelName: true,
        roomNumber: true,
        notes: true,
        pickupPartnerNote: true,
        exceptionStatus: true,
        cancelledEntitlementAmount: true,
        exceptionCases: {
          where: { kind: "CANCELLATION", status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } },
          select: {
            id: true,
            kind: true,
            status: true,
            affectedAdultCount: true,
            affectedChildCount: true,
            affectedInfantCount: true,
            affectedEntitlementAmount: true,
            finalAmount: true,
            proposedAmount: true,
          },
        },
        product: { select: { name: true } },
        commercialSnapshot: { select: { baseUsdAmount: true, addonUsdAmount: true, details: true } },
      },
    }),
  ]);
  const bookingMap = new Map(bookings.map((booking) => [booking.id, booking]));
  const statementRef = `ST-${statement.id.replaceAll("-", "").slice(0, 8).toUpperCase()}`;
  const receivingInstructions = await paymentInstructions(statement.currencyCode.trim());
  return {
    reference: statementRef,
    generatedAt: new Date(),
    agency: company.displayName ?? company.legalName,
    companyDetails: {
      legalName: company.legalName,
      displayName: company.displayName,
      contactName: company.contactName,
      contactEmail: company.contactEmail,
      contactPhone: company.contactPhone,
      country: company.country,
      city: company.city,
      businessType: company.businessType,
      partnerId: null,
    },
    bankDetails: {
      methods: receivingInstructions.methods,
      transferMemo: statementRef,
    },
    currency: statement.currencyCode.trim(),
    status: statement.status,
    periodStart: statement.periodStart,
    periodEnd: statement.periodEnd,
    opening: statement.openingBalance.toFixed(2),
    closing: statement.closingBalance.toFixed(2),
    contextMode: (statement as any).contextMode ?? "LIVE_HISTORICAL_CONTEXT",
    ...(() => {
      const isWalletLine = (type: string) => {
        const norm = type.toUpperCase();
        return norm.includes("WALLET") || norm === "FINANCE_TO_WALLET" || norm === "FINANCE_WITHDRAWAL";
      };

      const walletLines = statement.lines.filter((l) => isWalletLine(l.type));
      const activityLines = statement.lines.filter((l) => !isWalletLine(l.type));
      const netWalletAmount = walletLines.reduce((sum, l) => sum + (Number(l.signedAmount) || 0), 0);

      let totalDebitsSum = 0;
      let totalCreditsSum = 0;
      for (const line of statement.lines) {
        const amt = Number(line.signedAmount) || 0;
        if (amt > 0) totalDebitsSum += amt;
        else totalCreditsSum += Math.abs(amt);
      }

      return {
        totalDebits: totalDebitsSum.toFixed(2),
        totalCredits: totalCreditsSum.toFixed(2),
        walletTransfers: walletLines.length > 0
          ? {
              totalAmount: netWalletAmount.toFixed(2),
              itemCount: walletLines.length,
              items: [],
            }
          : undefined,
        lines: (() => {
          const bookingGroups = new Map<string, {
            bookingId: string;
            lines: typeof activityLines;
            b: any;
            netSignedAmount: number;
            chargeLine?: typeof activityLines[0];
            cancellationLine?: typeof activityLines[0];
            collectionLines: typeof activityLines;
            firstLine: typeof activityLines[0];
          }>();
          const standaloneActivityLines: typeof activityLines = [];

          for (const line of activityLines) {
            if (line.bookingId) {
              let grp = bookingGroups.get(line.bookingId);
              if (!grp) {
                const b = (line.booking ?? bookingMap.get(line.bookingId) ?? null) as any;
                grp = {
                  bookingId: line.bookingId,
                  lines: [],
                  b,
                  netSignedAmount: 0,
                  collectionLines: [],
                  firstLine: line,
                };
                bookingGroups.set(line.bookingId, grp);
              }
              grp.lines.push(line);
              grp.netSignedAmount += Number(line.signedAmount);
              const norm = line.type.toUpperCase();
              if (norm === "BOOKING_B2B_CHARGE") {
                grp.chargeLine = line;
              } else if (norm === "CANCELLATION_CHARGE" || norm === "NO_SHOW_CHARGE") {
                grp.cancellationLine = line;
              } else if (["FP_COLLECTION_APPLIED_TO_B2B", "FP_COLLECTION_APPLIED_TO_EXCEPTION", "PARTNER_CREDIT", "COLLECTION_RECONCILIATION"].includes(norm) || norm.includes("COLLECTION")) {
                grp.collectionLines.push(line);
              }
            } else {
              standaloneActivityLines.push(line);
            }
          }

          const consolidatedBookingRows = Array.from(bookingGroups.values()).map((grp) => {
            const b = grp.b;
            const partyParts: string[] = [];
            if (b?.adultCount) partyParts.push(`${b.adultCount} Adult${b.adultCount > 1 ? "s" : ""}`);
            if (b?.childCount) partyParts.push(`${b.childCount} Child${b.childCount > 1 ? "ren" : ""}`);
            if (b?.infantCount) partyParts.push(`${b.infantCount} Infant${b.infantCount > 1 ? "s" : ""}`);

            let svcDate: string | null = null;
            if (b?.serviceDate) {
              if (typeof b.serviceDate === "string") svcDate = (b.serviceDate as string).slice(0, 10);
              else if (b.serviceDate instanceof Date) svcDate = b.serviceDate.toISOString().slice(0, 10);
            }

            const totalPax = (b?.adultCount ?? 0) + (b?.childCount ?? 0) + (b?.infantCount ?? 0);
            const paxCount = totalPax > 0 ? `${totalPax} Pax` : null;
            const breakdownParts: string[] = [];
            if (b?.adultCount) breakdownParts.push(`${b.adultCount} AD`);
            if (b?.childCount) breakdownParts.push(`${b.childCount} CH`);
            if (b?.infantCount) breakdownParts.push(`${b.infantCount} INF`);
            const paxBreakdown = breakdownParts.length > 0 ? breakdownParts.join(" · ") : null;

            const isBookingPartiallyCancelled = Boolean(
              b?.isPartiallyCancelled ||
              (Number(b?.cancelledEntitlementAmount ?? 0) > 0 && !["CANCELLED", "NO_SHOW"].includes(b?.exceptionStatus ?? ""))
            );
            const isCancellation = !isBookingPartiallyCancelled && Boolean(
              b?.exceptionStatus === "CANCELLED" || (grp.cancellationLine && !grp.chargeLine)
            );

            const resolvedHotel = b?.pickupHotelName ?? null;
            const resolvedRoom = b?.roomNumber ?? null;
            const resolvedPax = paxCount;
            const resolvedTourTitle = b?.product?.name ?? grp.chargeLine?.memo ?? grp.firstLine.memo ?? "Tour & Service";
            const resolvedRef = b?.officialReference ?? null;

            const bCostCurrency = "costCurrencyCode" in (b ?? {}) ? (b as { costCurrencyCode?: string | null }).costCurrencyCode : null;
            const bTourCost = "tourCost" in (b ?? {}) ? (b as { tourCost?: string | null }).tourCost : null;
            const bExtraCost = "extraCost" in (b ?? {}) ? (b as { extraCost?: string | null }).extraCost : null;
            const bExtraServices = "extraServices" in (b ?? {}) ? (b as { extraServices?: Array<{ label?: string }> }).extraServices : null;

            const base = bCostCurrency === statement.currencyCode.trim() ? bTourCost : null;
            const extras = bCostCurrency === statement.currencyCode.trim() ? bExtraCost : null;
            const activeTourCost = (b as any)?.activeTourCost ?? base ?? (grp.chargeLine ? (Number(grp.chargeLine.signedAmount) - (Number(extras) || 0)).toFixed(2) : null);

            const postedCancellationFee = grp.cancellationLine
              ? Number(grp.cancellationLine.signedAmount).toFixed(2)
              : null;
            const contextFee = b?.cancellationFee != null ? (Number(b.cancellationFee) >= 0 ? Number(b.cancellationFee).toFixed(2) : null) : null;
            const cancellationFee = postedCancellationFee ?? contextFee;
            const hasZeroFee = postedCancellationFee === "0.00" || (postedCancellationFee == null && b?.cancellationFee === "0.00");
            const cancellationFeeStatus = (b as any)?.cancellationFeeStatus ?? null;
            const cancelledPaxBreakdown = b?.cancelledPaxBreakdown ?? null;
            const cancelledEntitlementAmount = b?.cancelledEntitlementAmount && Number(b.cancelledEntitlementAmount) > 0
              ? Number(b.cancelledEntitlementAmount).toFixed(2)
              : null;

            const tourCost = isBookingPartiallyCancelled
              ? (activeTourCost != null ? String(activeTourCost) : (base ?? grp.chargeLine?.signedAmount.toFixed(2) ?? null))
              : isCancellation
              ? (cancellationFee ?? "0.00")
              : (base ?? grp.chargeLine?.signedAmount.toFixed(2) ?? null);

            const extraCost = (extras != null && Number(extras) > 0) ? String(extras) : null;
            const extraLabel = bExtraServices?.map((item: any) => item.label).filter(Boolean).join(", ") ?? null;

            const colSum = grp.collectionLines.reduce((sum, l) => sum + Number(l.signedAmount), 0);
            const collectionMovement = colSum !== 0
              ? colSum.toFixed(2)
              : (b?.actualCollectionAmount && Number(b.actualCollectionAmount) !== 0
                ? (-Math.abs(Number(b.actualCollectionAmount))).toFixed(2)
                : null);

            const rawNotes = b?.notes || b?.pickupPartnerNote || null;
            let cleanNotes = rawNotes;
            if (cleanNotes) {
              cleanNotes = cleanNotes
                .replace(/FICTIONAL TEN-MONTH DEMONSTRATION\.?\s*No real guests, payments or services\.?/gi, "")
                .replace(/\|\s*Booking:\s*[0-9a-f-]{32,36}/gi, "")
                .replace(/Booking:\s*[0-9a-f-]{32,36}/gi, "")
                .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "")
                .replace(/Private pickup upgrade|Lunch upgrade|Equipment rental/gi, "")
                .replace(/^[\s|,–—-]+|[\s|,–—-]+$/g, "")
                .trim() || null;
            }
            if (cleanNotes && extraLabel && (cleanNotes.includes(extraLabel) || extraLabel.includes(cleanNotes))) {
              cleanNotes = null;
            }

            const badgeLabel = isBookingPartiallyCancelled
              ? "Partial Cancel"
              : isCancellation
              ? "Cancelled"
              : null;

            return {
              date: grp.firstLine.postedAt,
              reference: resolvedRef,
              description: resolvedTourTitle,
              amount: grp.netSignedAmount.toFixed(2),
              serviceDate: svcDate,
              tourTitle: resolvedTourTitle,
              leadGuestName: b?.leadGuestName ?? null,
              badgeLabel,
              isCancellation,
              isWalletTransfer: false,
              partySize: partyParts.length > 0 ? partyParts.join(", ") : null,
              category: isCancellation ? "Cancellation Fee" : "Booking Charge",
              hotel: resolvedHotel,
              room: resolvedRoom,
              paxCount: resolvedPax,
              paxBreakdown,
              tourCost,
              extraCost,
              extraLabel,
              collectionMovement,
              netMovement: grp.netSignedAmount.toFixed(2),
              notes: cleanNotes,
              cancelledPaxBreakdown,
              cancellationFee,
              cancellationFeeStatus,
              hasZeroFee,
              cancelledEntitlementAmount,
            };
          });

          const standaloneRows = standaloneActivityLines.map((line) => {
            const norm = line.type.toUpperCase();
            const isCancellation = norm === "CANCELLATION_CHARGE" || norm === "NO_SHOW_CHARGE";
            let category = "Ledger Adjustment";
            if (norm.includes("PAYMENT")) category = "Direct Wire Payment";
            else if (norm.includes("DISPUTE")) category = "Dispute Resolution";
            else if (norm === "PARTNER_CREDIT") category = "Partner Credit";

            const cleanDescription = (line.memo ?? line.type.replaceAll("_", " "))
              .replace(/\|\s*Booking:\s*[0-9a-f-]{32,36}/gi, "")
              .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "")
              .trim();

            return {
              date: line.postedAt,
              reference: null,
              description: cleanDescription,
              amount: line.signedAmount.toFixed(2),
              serviceDate: null,
              tourTitle: cleanDescription,
              leadGuestName: null,
              badgeLabel: null,
              isCancellation,
              isWalletTransfer: false,
              partySize: null,
              category,
              hotel: null,
              room: null,
              paxCount: null,
              paxBreakdown: null,
              tourCost: null,
              extraCost: null,
              extraLabel: null,
              collectionMovement: null,
              netMovement: line.signedAmount.toFixed(2),
              notes: null,
              cancelledPaxBreakdown: null,
              cancellationFee: null,
            };
          });

          return [...consolidatedBookingRows, ...standaloneRows].sort((a, b) => {
            const dateA = a.serviceDate || a.date.toISOString().slice(0, 10);
            const dateB = b.serviceDate || b.date.toISOString().slice(0, 10);
            return dateA.localeCompare(dateB);
          });
        })(),
  };
})(),
    correction: statement.reconciliation ? {
      originalClosing: statement.reconciliation.originalClosingBalance.toFixed(2),
      closing: statement.reconciliation.correctedClosingBalance.toFixed(2),
      reason: statement.reconciliation.reason,
      date: statement.reconciliation.createdAt,
    } : null,
  };
}
export async function sendDocumentPdf(kind: "voucher" | "statement", id: string, scope: string | null, actorId: string, request: Request, response: Response, next: NextFunction, prepare = false) {
  try {
    if (!prepare && request.query["download"] !== undefined) {
      const prepared = await downloads.get(request.query["download"], { actorId, scope, kind, id });
      if (!prepared) throw new DocumentAccessError(404, "This PDF download has expired. Prepare the document again.");
      if (kind === "voucher") {
        const booking = await database.booking.findUnique({ where: { id }, select: { version: true } });
        if (!booking) throw new DocumentAccessError(404, "This PDF download has expired. Prepare the document again.");
        if (prepared.bookingVersion === null || prepared.bookingVersion === undefined || prepared.bookingVersion !== booking.version) {
          await downloads.expire(request.query["download"]);
          throw new DocumentAccessError(404, "This PDF download has expired. Prepare the document again.");
        }
      }
      response.set({ "content-type": "application/pdf", "content-disposition": `attachment; filename="${prepared.filename}"`,
        "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-language": prepared.locale });
      response.send(prepared.bytes); return;
    }
    const locale = await pdfLocale(prepare ? object(request.body)["locale"] : request.query["locale"], actorId);
    const document = kind === "voucher" ? await bookingVoucherDocument(id, scope, locale) : await statementDocument(id, scope);
    const html = kind === "voucher" ? voucherHtml(document as VoucherDocument, locale, documentAssets()) : statementHtml(document as StatementDocument, locale, documentAssets());
    const bytes = await renderForDownload(actorId, scope, kind, id, html, document.reference);
    if (response.destroyed) return;
    const versionPart = kind === "voucher" && "version" in document && typeof document.version === "number" ? `-v${document.version}` : "";
    const filename = `${kind}-${document.reference.replace(/[^a-zA-Z0-9-]/g, "_")}${versionPart}-${locale.locale}.pdf`;
    if (prepare) {
      const bookingVersion = kind === "voucher" && "version" in document && typeof document.version === "number" ? document.version : null;
      const ticket = await downloads.put({ actorId, scope, kind, id, bytes, filename, locale: locale.locale, bookingVersion });
      if (!ticket) throw new PdfUnavailableError();
      const base = `/api/${scope ? "partner" : "platform"}`;
      const path = kind === "voucher" ? `${base}/bookings/submitted/${id}/voucher.pdf` : `${base}/statements/${id}/pdf`;
      response.set("cache-control", "private, no-store");
      response.status(201).json({ data: { downloadUrl: `${path}?download=${ticket.token}`, filename, locale: locale.locale, expiresAt: new Date(ticket.expiresAt).toISOString() } });
      return;
    }
    response.set({ "content-type": "application/pdf", "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-language": locale.locale });
    response.send(bytes);
  } catch (error) {
    if (error instanceof DocumentAccessError) response.status(error.status).json({ error: "DOCUMENT_UNAVAILABLE", message: error.message });
    else if (error instanceof PartnerStatementNotFoundError) response.status(404).json({ error: "STATEMENT_NOT_FOUND", message: error.message });
    else if (error instanceof PdfUnavailableError) { response.setHeader("retry-after", "10"); response.status(503).json({ error: "PDF_UNAVAILABLE", message: error.message }); }
    else next(error);
  }
}
import { frozenPassengerSelections } from "../bookings/booking-extra-service-cancellation.js";
