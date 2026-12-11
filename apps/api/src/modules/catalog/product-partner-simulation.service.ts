import { database } from "../../database.js";
import { BookingQuoteService, BookingQuoteConflictError, type BookingQuoteInput } from "../bookings/booking-quote.service.js";
import { partnerAccessTargetWhere, partnerAccessDateWhere, partnerCanBookProduct } from "./product-partner-access.js";
import { readPartnerBookingDates } from "./partner-booking-dates.service.js";
import { PrismaProductReadinessRepository } from "./prisma-product-readiness.repository.js";
import { evaluateProductReadiness } from "./product-readiness.service.js";
import { readUnlimitedGuideRules, unlimitedGuideRulePeriods } from "./unlimited-guide-schedule.js";
import { summarizePartnerGuideSchedules } from "./partner-guide-schedule.js";
import { localDateTimeToUtc } from "./product-availability.service.js";

export class ProductPartnerSimulationError extends Error {
  constructor(message: string, readonly code = 400) {
    super(message);
    this.name = "ProductPartnerSimulationError";
  }
}

export type PartnerSimulationInput = Readonly<{
  productId: string;
  partnerCompanyId: string;
  serviceDate: string; // YYYY-MM-DD
  departureLocalTime?: string | null | undefined;
  guestLanguageCode?: string | null | undefined;
  adultCount?: number | undefined;
  childCount?: number | undefined;
  infantCount?: number | undefined;
  requestedCapacityUnits?: number | null | undefined;
  selectedOptionChoiceIds?: readonly string[] | undefined;
  selectedOptionQuantities?: Record<string, number> | undefined;
  selectedOptionPassengerQuantities?: Record<string, Record<string, number>> | undefined;
  settlementCurrencyCode?: string | null | undefined;
  promotionCode?: string | null | undefined;
  rehearsalMode?: boolean | undefined;
}>;

export class ProductPartnerSimulationService {
  async simulate(input: PartnerSimulationInput, now = new Date()) {
    return database.$transaction(async (tx) => {
      const product = await tx.product.findUnique({
        where: { id: input.productId },
        select: {
          id: true,
          code: true,
          name: true,
          status: true,
          partnerAccessMode: true,
          bookingUnit: true,
          bookingCutoffMinutes: true,
          durationMinutes: true,
          guestLanguageCodes: true,
          guideLanguageMode: true,
          category: {
            select: { id: true, name: true, isActive: true },
          },
          availabilityPolicy: {
            select: { timeZone: true, serviceMode: true },
          },
          departureRules: {
            where: { isActive: true },
            orderBy: { localTime: "asc" },
            select: { id: true, localTime: true, capacityLimit: true },
          },
          optionGroups: {
            where: { isActive: true },
            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
            select: {
              id: true,
              code: true,
              label: true,
              isRequired: true,
              selectionMode: true,
              choices: {
                where: { isActive: true },
                orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
                select: {
                  id: true,
                  code: true,
                  label: true,
                  isIncluded: true,
                  extraPricingUnit: true,
                  eligibleAdults: true,
                  eligibleChildren: true,
                  eligibleInfants: true,
                },
              },
            },
          },
        },
      });

      if (!product) {
        throw new ProductPartnerSimulationError("The tour was not found.", 404);
      }

      const partner = await tx.partnerCompany.findUnique({
        where: { id: input.partnerCompanyId },
        select: {
          id: true,
          legalName: true,
          displayName: true,
          status: true,
          preferredSettlementCurrency: true,
          scheduledSettlementCurrency: true,
          scheduledSettlementCurrencyEffectiveAt: true,
          groupMemberships: {
            where: { group: { isArchived: false } },
            select: { group: { select: { id: true, name: true } } },
          },
        },
      });

      if (!partner) {
        throw new ProductPartnerSimulationError("The partner company was not found.", 404);
      }

      const effectivePartnerCurrency =
        partner.scheduledSettlementCurrency &&
        partner.scheduledSettlementCurrencyEffectiveAt &&
        now >= partner.scheduledSettlementCurrencyEffectiveAt
          ? partner.scheduledSettlementCurrency
          : partner.preferredSettlementCurrency ?? "USD";

      const partnerGroupNames = partner.groupMemberships.map((m) => m.group.name);
      const isPartnerActive = partner.status === "ACTIVE";
      const isCategoryActive = product.category.isActive;
      const isArchived = product.status === "ARCHIVED";
      const isDraftOrUnpublished = product.status === "DRAFT" || product.status === "UNPUBLISHED";
      const isRehearsal = input.rehearsalMode ?? isDraftOrUnpublished;

      // Evaluate publication readiness for rehearsal
      let readinessBlockers: Array<{ section: string; message: string }> = [];
      let readyToPublish = true;
      if (isDraftOrUnpublished || isRehearsal) {
        try {
          const facts = await new PrismaProductReadinessRepository(tx).inspect(product.id);
          if (facts) {
            const readiness = evaluateProductReadiness(facts);
            readyToPublish = readiness.readyToPublish;
            readinessBlockers = readiness.blockers.map((b) => ({
              section: b.section,
              message: b.message,
            }));
          }
        } catch {
          // Readiness evaluation failure should not crash simulation
        }
      }

      const serviceDateObj = new Date(`${input.serviceDate}T00:00:00.000Z`);
      let departureLocalTime = input.departureLocalTime ?? null;
      const adultCount = Math.max(0, input.adultCount ?? 1);
      const childCount = Math.max(0, input.childCount ?? 0);
      const infantCount = Math.max(0, input.infantCount ?? 0);
      const totalParty = adultCount + childCount + infantCount;

      // Check dates via partner booking dates service (transaction-aware)
      const dateRangeMonth = input.serviceDate.slice(0, 7);
      const fromDate = `${dateRangeMonth}-01`;
      const toDate = `${dateRangeMonth}-31`;
      const calendarData = await readPartnerBookingDates(
        product.id,
        partner.id,
        fromDate,
        toDate,
        undefined,
        now,
        tx
      );
      const calendarDay = calendarData?.days.find((d) => d.date === input.serviceDate);

      // Departures evaluation for this partner and service date
      const configuredDepartures = await Promise.all(
        product.departureRules.map(async (dep) => {
          const isAllowed = await partnerCanBookProduct(product.id, partner.id, serviceDateObj, dep.localTime, tx);
          let remaining: number | null = null;
          if (dep.capacityLimit !== null) {
            const bookedAgg = await tx.capacityReservation.aggregate({
              where: {
                productId: product.id,
                serviceDate: serviceDateObj,
                departureLocalTime: dep.localTime,
                status: { in: ["HELD", "CONFIRMED"] },
              },
              _sum: { units: true },
            });
            remaining = Math.max(0, dep.capacityLimit - (bookedAgg._sum.units ?? 0));
          }
          return {
            localTime: dep.localTime,
            isAllowed,
            capacityLimit: dep.capacityLimit,
            remainingCapacity: remaining,
          };
        })
      );

      // Auto-default departure to first allowed departure if not provided or unconfigured
      if (!departureLocalTime && configuredDepartures.length > 0) {
        departureLocalTime = configuredDepartures.find((d) => d.isAllowed)?.localTime ?? configuredDepartures[0]?.localTime ?? null;
      }

      // Access rules check
      const accessWhere = {
        productId: product.id,
        AND: [
          partnerAccessTargetWhere(partner.id),
          partnerAccessDateWhere(serviceDateObj, departureLocalTime ?? undefined),
        ],
      };

      const [matchingRules, denyRulesCount, liveCanBook, allPartnerSchedules] = await Promise.all([
        tx.productAccessRule.findMany({
          where: accessWhere,
          orderBy: [{ effect: "desc" }, { id: "asc" }],
          select: {
            id: true,
            effect: true,
            target: true,
            startDate: true,
            endDate: true,
            group: { select: { name: true } },
            schedule: {
              select: {
                id: true,
                scheduleType: true,
                weekdays: true,
                dates: true,
                extraDates: true,
                departures: true,
              },
            },
          },
        }),
        tx.productAccessRule.count({
          where: { ...accessWhere, effect: "DENY" },
        }),
        partnerCanBookProduct(product.id, partner.id, serviceDateObj, departureLocalTime ?? undefined, tx),
        tx.productAccessSchedule.findMany({
          where: {
            productId: product.id,
            rules: {
              some: partnerAccessTargetWhere(partner.id),
            },
          },
          select: {
            id: true,
            effect: true,
            scheduleType: true,
            weekdays: true,
            dates: true,
            extraDates: true,
            departures: true,
            startDate: true,
            endDate: true,
          },
        }),
      ]);

      // Cutoff calculation
      const timeZone = product.availabilityPolicy?.timeZone ?? "Africa/Cairo";
      let isCutoffPassed = false;
      let deadlineUtc: string | null = null;
      let deadlineLocal: string | null = null;
      let isOnRequest = false;

      if (departureLocalTime) {
        const departureException = await tx.productDepartureException.findFirst({
          where: { productId: product.id, serviceDate: serviceDateObj, localTime: departureLocalTime },
          select: { state: true },
        });
        if (departureException?.state === "ON_REQUEST") {
          isOnRequest = true;
        }
      }

      if (departureLocalTime && product.bookingCutoffMinutes !== null && product.bookingCutoffMinutes >= 0) {
        try {
          const serviceStartsAt = localDateTimeToUtc(input.serviceDate, departureLocalTime, timeZone);
          const deadline = new Date(serviceStartsAt.getTime() - product.bookingCutoffMinutes * 60_000);
          deadlineUtc = deadline.toISOString();
          deadlineLocal = new Intl.DateTimeFormat("en-US", {
            timeZone,
            dateStyle: "medium",
            timeStyle: "short",
          }).format(deadline);
          if (now.getTime() > deadline.getTime()) {
            isCutoffPassed = true;
          }
        } catch {
          // Timezone conversion fallback
        }
      }

      // Capacity calculation
      let isCapacitySufficient = true;
      let remainingCapacity: number | null = null;
      if (departureLocalTime) {
        const matchingDeparture = product.departureRules.find((d) => d.localTime === departureLocalTime);
        const limit = matchingDeparture?.capacityLimit ?? null;
        if (limit !== null) {
          const bookedUnitsAgg = await tx.capacityReservation.aggregate({
            where: {
              productId: product.id,
              serviceDate: serviceDateObj,
              departureLocalTime,
              status: { in: ["HELD", "CONFIRMED"] },
            },
            _sum: { units: true },
          });
          const booked = bookedUnitsAgg._sum.units ?? 0;
          remainingCapacity = Math.max(0, limit - booked);
          const requestedUnits = input.requestedCapacityUnits ?? totalParty;
          if (remainingCapacity < requestedUnits) {
            isCapacitySufficient = false;
          }
        }
      }

      // Check stop-sell
      const isDateStopSell = calendarDay ? !calendarDay.bookable && calendarDay.reason === "STOP_SELL" : false;

      // Construct eligibility diagnostics
      type ReasonItem = {
        category: "ACCESS_RULE" | "CATEGORY" | "PARTNER" | "SCHEDULE" | "STOP_SELL" | "CUTOFF" | "CAPACITY" | "STATUS";
        passed: boolean;
        message: string;
        sectionShortcut?: "access" | "schedule" | "pricing" | "basics" | "ageRules" | "documents" | "cutoff" | "capacity";
      };
      const reasons: ReasonItem[] = [];

      // Status check
      if (isArchived) {
        reasons.push({
          category: "STATUS",
          passed: false,
          message: "Tour is archived. Restoration to draft is required before partners can access it.",
          sectionShortcut: "basics",
        });
      } else if (isDraftOrUnpublished) {
        reasons.push({
          category: "STATUS",
          passed: isRehearsal,
          message: isRehearsal
            ? `Tour is ${product.status}. Simulating post-publication behavior.`
            : `Tour is ${product.status}. It must be published to become visible to partners.`,
          sectionShortcut: "basics",
        });
      } else {
        reasons.push({
          category: "STATUS",
          passed: true,
          message: "Tour is published and visible in the catalog.",
        });
      }

      // Category check
      reasons.push({
        category: "CATEGORY",
        passed: isCategoryActive,
        message: isCategoryActive
          ? `Category "${product.category.name}" is active.`
          : `Category "${product.category.name}" is inactive. Tours in inactive categories cannot be booked.`,
        sectionShortcut: "basics",
      });

      // Partner check
      reasons.push({
        category: "PARTNER",
        passed: isPartnerActive,
        message: isPartnerActive
          ? `Partner "${partner.displayName || partner.legalName}" is active.`
          : `Partner account is ${partner.status}. Inactive partners cannot place bookings.`,
      });

      // Access rules check
      const hasDeny = denyRulesCount > 0;
      const isPublic = product.partnerAccessMode === "PUBLIC";
      const hasAllow = matchingRules.some((r) => r.effect === "ALLOW");
      const accessPassed = !hasDeny && (isPublic || hasAllow);

      if (hasDeny) {
        reasons.push({
          category: "ACCESS_RULE",
          passed: false,
          message: "Partner access is blocked by an explicit exclusion (DENY) rule.",
          sectionShortcut: "access",
        });
      } else if (!accessPassed) {
        reasons.push({
          category: "ACCESS_RULE",
          passed: false,
          message: "No matching ALLOW rule grants access for this partner and date.",
          sectionShortcut: "access",
        });
      } else {
        reasons.push({
          category: "ACCESS_RULE",
          passed: true,
          message: isPublic
            ? "Tour partner access mode is Public."
            : "Partner has an active ALLOW access rule for this date.",
          sectionShortcut: "access",
        });
      }

      // Stop-sell check
      if (isDateStopSell) {
        reasons.push({
          category: "STOP_SELL",
          passed: false,
          message: "Service date has an active stop-sell closure.",
          sectionShortcut: "schedule",
        });
      }

      // Cutoff check
      if (isCutoffPassed) {
        reasons.push({
          category: "CUTOFF",
          passed: false,
          message: `Booking cutoff passed (Deadline was ${deadlineLocal || "earlier"}).`,
          sectionShortcut: "cutoff",
        });
      }

      // Capacity check
      if (!isCapacitySufficient) {
        reasons.push({
          category: "CAPACITY",
          passed: false,
          message: `Requested party (${input.requestedCapacityUnits ?? totalParty}) exceeds remaining capacity (${remainingCapacity ?? 0}).`,
          sectionShortcut: "capacity",
        });
      }

      // Synthesize overall eligibility status
      let eligibilityStatus: "ALLOWED" | "AVAILABLE_ON_REQUEST" | "DENIED" | "INCOMPLETE_CHECK" = "ALLOWED";
      let headline = "Partner can view and book this tour.";

      if (isArchived) {
        eligibilityStatus = "DENIED";
        headline = "Tour is archived. Restoration required.";
      } else if (!isCategoryActive) {
        eligibilityStatus = "DENIED";
        headline = "Category is inactive.";
      } else if (!isPartnerActive) {
        eligibilityStatus = "DENIED";
        headline = "Partner company is not active.";
      } else if (!accessPassed) {
        eligibilityStatus = "DENIED";
        headline = hasDeny ? "Partner access is explicitly denied." : "Partner has no access rule for this date.";
      } else if (isDateStopSell) {
        eligibilityStatus = "DENIED";
        headline = "Date is closed by a stop-sell.";
      } else if (isCutoffPassed) {
        eligibilityStatus = "DENIED";
        headline = "Booking cutoff deadline has passed.";
      } else if (!isCapacitySufficient) {
        eligibilityStatus = "DENIED";
        headline = "Tour Time Slot has insufficient remaining capacity.";
      } else if (isDraftOrUnpublished && !isRehearsal) {
        eligibilityStatus = "DENIED";
        headline = "Tour is unpublished.";
      } else if (isRehearsal && !readyToPublish) {
        eligibilityStatus = "INCOMPLETE_CHECK";
        headline = "Tour draft has missing required publication settings.";
      } else if (isOnRequest) {
        eligibilityStatus = "AVAILABLE_ON_REQUEST";
        headline = "Tour Time Slot is available on request.";
      } else {
        eligibilityStatus = "ALLOWED";
        headline = "Partner can view and book this tour.";
      }

      const isAllowed = eligibilityStatus === "ALLOWED" || eligibilityStatus === "AVAILABLE_ON_REQUEST";

      // Pricing & Quote calculation
      const settlementCurrency = input.settlementCurrencyCode || effectivePartnerCurrency;
      let pricingResult: any = null;
      let pricingError: string | null = null;

      try {
        const quoteService = new BookingQuoteService();
        const quoteInput: BookingQuoteInput = {
          partnerCompanyId: partner.id,
          productId: product.id,
          serviceDate: serviceDateObj,
          adultCount,
          childCount,
          infantCount,
          requestedCapacityUnits: input.requestedCapacityUnits ?? null,
          selectedOptionChoiceIds: (input.selectedOptionChoiceIds as string[]) ?? [],
          selectedOptionQuantities: input.selectedOptionQuantities,
          selectedOptionPassengerQuantities: input.selectedOptionPassengerQuantities,
          settlementCurrencyCode: settlementCurrency,
          promotionCode: input.promotionCode ?? null,
        };

        const quote = await quoteService.calculateSimulationQuote(tx, quoteInput, now, {
          bypassPublishCheck: isRehearsal,
          bypassAccessCheck: true,
        });

        pricingResult = {
          isReferenceOnly: eligibilityStatus === "DENIED",
          baseUsdAmount: quote.baseUsdAmount,
          addonUsdAmount: quote.addonUsdAmount,
          discountUsdAmount: quote.discountUsdAmount,
          finalUsdAmount: quote.finalUsdAmount,
          settlementCurrencyCode: quote.settlementCurrencyCode,
          settlementAmount: quote.settlementAmount,
          fx: quote.fx,
          promotion: quote.promotion,
          lines: quote.lines.map((l) => ({
            kind: l.kind,
            code: l.code,
            label: l.label,
            quantity: l.quantity,
            amountUsd: l.amountUsd,
            totalUsd: l.totalUsd,
            baseAmountUsd: l.baseAmountUsd ?? l.amountUsd,
            baseTotalUsd: l.baseTotalUsd ?? l.totalUsd,
            source: l.source,
            unitSettlementAmount: l.unitSettlementAmount,
            totalSettlementAmount: l.totalSettlementAmount,
            pricingUnit: l.pricingUnit,
            chargeUnit: l.chargeUnit,
          })),
        };
      } catch (err) {
        pricingError = err instanceof BookingQuoteConflictError ? err.message : "Price calculation could not be completed.";
      }

      // Guide schedules & availability
      const guideRules = await readUnlimitedGuideRules(tx, [product.id]);
      const activeGuideRules = guideRules.filter(
        (r) => unlimitedGuideRulePeriods(r, input.serviceDate).length > 0
      );
      const upcomingAssignments = await tx.guideAssignment.findMany({
        where: {
          productId: product.id,
          serviceDate: { gte: serviceDateObj },
        },
        include: { guide: { select: { name: true } } },
        orderBy: [{ serviceDate: "asc" }, { departureLocalTime: "asc" }],
        take: 50,
      });

      const summaries = summarizePartnerGuideSchedules(upcomingAssignments, activeGuideRules).get(product.id) ?? [];
      const schedules = product.guestLanguageCodes.map((lang) => {
        const patterns = summaries.find((s) => s.languageCode === lang)?.patterns ?? [];
        const rulesForLang = activeGuideRules.filter((r) => r.languageCode === lang);
        const periods = rulesForLang.flatMap((r) => unlimitedGuideRulePeriods(r, input.serviceDate));
        const isUnlimited = periods.some((p) => p.endDate === null);
        const firstPeriod = periods[0];
        let validityDescription = "Not scheduled";
        if (firstPeriod) {
          validityDescription = isUnlimited
            ? `From ${firstPeriod.startDate} (No end date)`
            : firstPeriod.endDate
            ? `${firstPeriod.startDate} to ${firstPeriod.endDate}`
            : `From ${firstPeriod.startDate}`;
        }
        return {
          languageCode: lang,
          validityDescription,
          unlimited: isUnlimited,
          patterns,
          weekdays: Array.from(new Set(rulesForLang.map((r) => r.weekday))).sort(),
          departureTimes: Array.from(new Set(rulesForLang.map((r) => r.departureLocalTime))).sort(),
          firstDate: firstPeriod?.startDate ?? null,
          lastDate: firstPeriod?.endDate ?? null,
        };
      });

      // Find assigned guide for selected departure and language if provided
      let assignedGuideName: string | null = null;
      if (departureLocalTime && input.guestLanguageCode) {
        const match = upcomingAssignments.find(
          (a) =>
            a.serviceDate.toISOString().slice(0, 10) === input.serviceDate &&
            a.departureLocalTime === departureLocalTime &&
            a.languageCode === input.guestLanguageCode
        );
        if (match?.guide) {
          assignedGuideName = match.guide.name;
        }
      }

      // Document requirements (visibility: PARTNER_AND_PLATFORM)
      const docRequirements = await tx.productDocumentRequirement.findMany({
        where: { productId: product.id, isActive: true },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          id: true,
          code: true,
          title: true,
          scope: true,
          isRequired: true,
          allowedMimeTypes: true,
          maxSizeBytes: true,
          visibility: true,
          adultRequirement: true,
          childRequirement: true,
          infantRequirement: true,
        },
      });

      const partnerDocuments = docRequirements
        .filter((d) => d.visibility === "PARTNER_AND_PLATFORM")
        .map((d) => {
          const exts = (d.allowedMimeTypes ?? []).map((m) => {
            if (m.includes("pdf")) return "PDF";
            if (m.includes("jpeg") || m.includes("jpg")) return "JPG";
            if (m.includes("png")) return "PNG";
            if (m.includes("webp")) return "WEBP";
            return m.split("/")[1]?.toUpperCase() ?? m;
          });
          return {
            id: d.id,
            code: d.code,
            title: d.title,
            scope: d.scope,
            isRequired: d.isRequired,
            timing: "Collected after booking confirmation (12-hour warning applies before the tour time slot)",
            allowedExtensions: exts.length > 0 ? exts : ["PDF", "JPG", "PNG"],
            allowedMimeTypes: d.allowedMimeTypes ?? [],
            maxSizeBytes: d.maxSizeBytes ?? 10 * 1024 * 1024,
          };
        });

      // Cancellation rules
      const exceptionRules = await tx.productExceptionRule.findMany({
        where: { productId: product.id },
        orderBy: [{ kind: "asc" }, { minimumHoursBeforeService: "desc" }],
      });

      const cancellationRules = exceptionRules.map((r) => {
        let label = "";
        let feePercentage = 0;
        if (r.chargeKind === "NONE") {
          label = `Free cancellation (> ${r.minimumHoursBeforeService}h before the tour time slot)`;
          feePercentage = 0;
        } else if (r.chargeKind === "PERCENTAGE") {
          feePercentage = Math.round(Number(r.chargeValue));
          label = `${feePercentage}% fee (within ${r.minimumHoursBeforeService}h)`;
        } else if (r.chargeKind === "FULL") {
          feePercentage = 100;
          label = `Non-refundable (100% fee within ${r.minimumHoursBeforeService}h)`;
        } else {
          label = `$${r.chargeValue} fee (within ${r.minimumHoursBeforeService}h)`;
        }
        return {
          id: r.id,
          kind: r.kind,
          hoursBeforeDeparture: r.minimumHoursBeforeService,
          feePercentage,
          chargeKind: r.chargeKind,
          chargeValue: String(r.chargeValue),
          label,
        };
      });

      // Enabled settlement currencies
      const enabledCurrencies = await tx.settlementCurrency.findMany({
        where: { isEnabled: true },
        select: { code: true, displayName: true },
        orderBy: { code: "asc" },
      });

      return {
        inputs: {
          productId: product.id,
          partnerCompanyId: partner.id,
          serviceDate: input.serviceDate,
          departureLocalTime,
          guestLanguageCode: input.guestLanguageCode ?? product.guestLanguageCodes[0] ?? null,
          adultCount,
          childCount,
          infantCount,
          requestedCapacityUnits: input.requestedCapacityUnits ?? null,
          selectedOptionChoiceIds: input.selectedOptionChoiceIds ?? [],
          settlementCurrencyCode: settlementCurrency,
          rehearsalMode: isRehearsal,
        },
        checkedAt: now.toISOString(),
        effectivePartnerCurrency,
        availableCurrencies: enabledCurrencies,
        optionGroups: product.optionGroups,
        departures: configuredDepartures,
        visibility: {
          productStatus: product.status,
          isCatalogVisible: product.status === "PUBLISHED" && isCategoryActive,
          isCategoryActive,
          isPartnerActive,
          categoryName: product.category.name,
          partnerName: partner.displayName || partner.legalName,
          partnerStatus: partner.status,
          partnerGroupNames,
        },
        eligibility: {
          status: eligibilityStatus,
          isAllowed,
          canCreateBooking: isAllowed && isPartnerActive,
          productRuleAllowed: accessPassed,
          partnerOperationalAllowed: isPartnerActive,
          isRehearsal,
          headline,
          reasons,
          matchingRules: matchingRules.map((r) => ({
            id: r.id,
            effect: r.effect,
            target: r.target,
            groupName: r.group?.name ?? null,
            startDate: r.startDate?.toISOString().slice(0, 10) ?? null,
            endDate: r.endDate?.toISOString().slice(0, 10) ?? null,
            schedule: r.schedule
              ? {
                  id: r.schedule.id,
                  scheduleType: r.schedule.scheduleType,
                  weekdays: r.schedule.weekdays,
                  dates: r.schedule.dates,
                  extraDates: r.schedule.extraDates,
                  departures: r.schedule.departures,
                }
              : null,
          })),
          partnerSchedules: allPartnerSchedules.map((s) => ({
            id: s.id,
            effect: s.effect,
            scheduleType: s.scheduleType,
            weekdays: s.weekdays,
            dates: s.dates,
            extraDates: s.extraDates,
            departures: s.departures,
            startDate: s.startDate?.toISOString().slice(0, 10) ?? null,
            endDate: s.endDate?.toISOString().slice(0, 10) ?? null,
          })),
          cutoff: {
            cutoffMinutes: product.bookingCutoffMinutes,
            deadlineUtc,
            deadlineLocal,
            timeZone,
            isPassed: isCutoffPassed,
          },
          capacity: {
            requestedParty: input.requestedCapacityUnits ?? totalParty,
            availableUnits: remainingCapacity,
            isSufficient: isCapacitySufficient,
          },
        },
        rehearsal: isRehearsal
          ? {
              isRehearsal: true,
              readyToPublish,
              blockers: readinessBlockers,
            }
          : undefined,
        pricing: pricingResult
          ? {
              ...pricingResult,
              error: pricingError ?? undefined,
            }
          : pricingError
          ? {
              isReferenceOnly: true,
              baseUsdAmount: "0.00",
              addonUsdAmount: "0.00",
              discountUsdAmount: "0.00",
              finalUsdAmount: "0.00",
              settlementCurrencyCode: settlementCurrency,
              settlementAmount: "0.00",
              fx: { rateVersionId: null, unitsPerUsd: "1.000000", effectiveFrom: null },
              promotion: null,
              lines: [],
              error: pricingError,
            }
          : null,
        guides: {
          configuredLanguages: product.guestLanguageCodes,
          assignedGuideName,
          isOptionalGuide: product.guideLanguageMode === "OPTIONAL",
          schedules,
          departureLanguages: product.guestLanguageCodes,
        },
        documents: {
          requirements: partnerDocuments,
          enforcementNotice:
            "Required traveler files are collected after booking confirmation. 12-hour warning applies before the tour time slot.",
        },
        cancellation: {
          configuredRules: cancellationRules,
          disclaimer:
            "Configured cancellation fee schedule. Final booking still validates traveler details, payment, and latest availability.",
        },
      };
    }, { isolationLevel: "RepeatableRead" });
  }
}
