import { database } from "../../database.js";
import { localDateTimeToUtc, ProductAvailabilityService } from "./product-availability.service.js";
import { PrismaProductAvailabilityRepository } from "./prisma-product-availability.repository.js";
import { readUnlimitedGuideRules, unlimitedGuideRuleMatches, unlimitedGuideRulePeriods, saveUnlimitedGuideRule, excludeUnlimitedGuideRule, removeUnlimitedGuideRule } from "./unlimited-guide-schedule.js";
import { summarizePartnerGuideSchedules } from "./partner-guide-schedule.js";
import { randomUUID } from "node:crypto";

type Tx = Pick<typeof database, "product" | "guideAssignment" | "booking" | "guide" | "$queryRawUnsafe">;
export class GuideConflictError extends Error {}
const overlaps = (startsAt: Date, endsAt: Date) => ({ startsAt: { lt: endsAt }, endsAt: { gt: startsAt } });
export async function validateBookingGuide(tx: Tx,
  booking: { id: string; productId: string; serviceDate: Date; departureLocalTime: string | null;
    guestLanguageCode: string; adultCount: number; childCount: number; infantCount: number }, fallbackTime: string) {
  const product = await tx.product.findUniqueOrThrow({ where: { id: booking.productId }, select: { guestLanguageCodes: true, guideLanguageMode: true, durationMinutes: true, availabilityPolicy: true } });
  if (!product.guestLanguageCodes.includes(booking.guestLanguageCode)) {
    throw new GuideConflictError("Select an available guest language for this tour.");
  }
  const departureLocalTime = booking.departureLocalTime ?? fallbackTime;
  const rule = (await readUnlimitedGuideRules(tx, [booking.productId])).find((item) => item.languageCode === booking.guestLanguageCode
    && unlimitedGuideRuleMatches(item, booking.serviceDate.toISOString().slice(0, 10), departureLocalTime));
  let assignment = await tx.guideAssignment.findUnique({ where: { productId_serviceDate_departureLocalTime_languageCode: {
    productId: booking.productId, serviceDate: booking.serviceDate,
    departureLocalTime: booking.departureLocalTime ?? fallbackTime, languageCode: booking.guestLanguageCode,
  } }, include: { guide: { include: { absences: true } } } });
  if (!assignment && rule) {
    if (!product.availabilityPolicy || !product.durationMinutes) return null;
    // Booking callers hold the Product lock. Create only the compatibility reference needed
    // by this booking; availability reads never write or generate an arbitrary time horizon.
    const guideId = await new GuideService().ensureProductLanguageGuide(tx, booking.productId, booking.guestLanguageCode);
    const startsAt = localDateTimeToUtc(booking.serviceDate.toISOString().slice(0, 10), departureLocalTime, product.availabilityPolicy.timeZone);
    assignment = await tx.guideAssignment.create({ data: { productId: booking.productId, serviceDate: booking.serviceDate,
      departureLocalTime, languageCode: booking.guestLanguageCode, guideId, startsAt,
      endsAt: new Date(startsAt.getTime() + product.durationMinutes * 60_000) }, include: { guide: { include: { absences: true } } } });
  }
  if (!assignment) {
    return null;
  }
  // An explicit language-only rule is authoritative; existing booked references remain intact.
  if (rule) return assignment;
  if (!assignment.guide.isActive || !assignment.guide.languageCodes.includes(booking.guestLanguageCode) ||
    assignment.guide.absences.some((absence) => absence.startsAt < assignment.endsAt && absence.endsAt > assignment.startsAt)) {
    return null;
  }
  return assignment;
}

export class GuideService {
  async saveGuide(id: string | null, input: { name: string; contact: string | null; languageCodes: string[];
    isActive: boolean; notes: string | null; reason?: string | undefined }, actorId: string) {
    return database.$transaction(async (tx) => {
      const { reason, ...data } = input;
      const before = id ? await tx.guide.update({ where: { id }, data: { updatedAt: new Date() } }) : null;
      if (id && (!data.isActive || before?.languageCodes.some((code) => !data.languageCodes.includes(code)))) {
        if (await tx.guideAssignment.count({ where: { guideId: id, endsAt: { gt: new Date() } } })) {
          throw new GuideConflictError("Reassign upcoming tour time slots before deactivating a guide or reducing their languages.");
        }
      }
      const guide = id ? await tx.guide.update({ where: { id }, data }) : await tx.guide.create({ data });
      await tx.administrativeAuditEvent.create({ data: { actorId, category: "CATALOG", entityType: "GUIDE", entityId: guide.id,
        action: id ? "GUIDE_UPDATED" : "GUIDE_CREATED", detail: JSON.stringify({ reason: reason || (id ? "Guide profile updated" : "Guide created"), before, after: guide }) } });
      return guide;
    });
  }
  async absence(guideId: string, startsAt: Date, endsAt: Date, reason: string | undefined, actorId: string) {
    return database.$transaction(async (tx) => {
      await tx.guide.update({ where: { id: guideId }, data: { updatedAt: new Date() } });
      if (await tx.guideAssignment.count({ where: { guideId, ...overlaps(startsAt, endsAt) } })) {
        throw new GuideConflictError("Reassign conflicting tour time slots before marking the guide unavailable.");
      }
      const row = await tx.guideAbsence.create({ data: { guideId, startsAt, endsAt, reason: reason || "Guide unavailable" } });
      await tx.administrativeAuditEvent.create({ data: { actorId, category: "CATALOG", entityType: "GUIDE", entityId: guideId,
        action: "GUIDE_UNAVAILABLE", detail: JSON.stringify(row) } });
      return row;
    });
  }
  async assign(input: { productId: string; serviceDate: string; departureLocalTime: string; languageCode: string;
    guideId: string; reason?: string | undefined }, actorId: string) {
    return database.$transaction(async (tx) => {
      // All seat reservations and guide assignments serialize on the product.
      const product = await tx.product.update({ where: { id: input.productId }, data: { updatedAt: new Date() },
        include: { availabilityPolicy: true } });
      const guide = await tx.guide.update({ where: { id: input.guideId }, data: { updatedAt: new Date() } });
      if (!guide.isActive || !guide.languageCodes.includes(input.languageCode) || !product.guestLanguageCodes.includes(input.languageCode)) {
        throw new GuideConflictError("Choose an active guide who speaks the configured tour language.");
      }
      if (!product.availabilityPolicy || !product.durationMinutes) throw new GuideConflictError("Configure the tour schedule and duration first.");
      const key = { productId: input.productId, serviceDate: new Date(`${input.serviceDate}T00:00:00Z`),
        departureLocalTime: input.departureLocalTime, languageCode: input.languageCode };
      const bookings = await tx.booking.findMany({ where: { productId: key.productId, serviceDate: key.serviceDate,
        guestLanguageCode: key.languageCode, OR: [{ departureLocalTime: key.departureLocalTime },
          ...(product.availabilityPolicy.localStartTime === key.departureLocalTime ? [{ departureLocalTime: null }] : [])],
        capacityReservation: { status: { in: ["HELD", "CONFIRMED"] } } } });
      const confirmedStarts = [...new Set(bookings.filter((booking) => booking.approvalStatus === "CONFIRMED" && booking.serviceStartsAt).map((booking) => booking.serviceStartsAt!.getTime()))];
      if (confirmedStarts.length > 1) throw new GuideConflictError("Confirmed bookings have conflicting saved tour time slots. Review them before assigning a guide.");
      const startsAt = confirmedStarts.length ? new Date(confirmedStarts[0]!) : localDateTimeToUtc(input.serviceDate, input.departureLocalTime, product.availabilityPolicy.timeZone);
      const endsAt = new Date(Math.max(startsAt.getTime() + product.durationMinutes * 60000, ...bookings.map((booking) => booking.serviceEndsAt?.getTime() ?? 0)));
      if (startsAt <= new Date()) throw new GuideConflictError("Guide assignments can only change before the tour time slot.");
      if (!bookings.length) {
        const window = await new ProductAvailabilityService(new PrismaProductAvailabilityRepository()).preview(input.productId, input.serviceDate, new Date(), true);
        if (!(product.availabilityPolicy.serviceMode === "DATE_ONLY" && window.state !== "CLOSED" && product.availabilityPolicy.localStartTime === input.departureLocalTime) && !window.departures.some((departure) => departure.localTime === input.departureLocalTime)) throw new GuideConflictError("Choose an open tour time slot for this service date.");
      }
      const before = await tx.guideAssignment.findUnique({ where: { productId_serviceDate_departureLocalTime_languageCode: key } });
      if (await tx.guideAbsence.count({ where: { guideId: guide.id, ...overlaps(startsAt, endsAt) } }) ||
        await tx.guideAssignment.count({ where: { guideId: guide.id, ...(before ? { id: { not: before.id } } : {}), ...overlaps(startsAt, endsAt) } })) {
        throw new GuideConflictError("This guide has another assignment or is unavailable during that time.");
      }
      const data = { guideId: guide.id, startsAt, endsAt };
      const assignment = await tx.guideAssignment.upsert({ where: { productId_serviceDate_departureLocalTime_languageCode: key },
        create: { ...key, ...data }, update: data });
      const audit = await tx.administrativeAuditEvent.create({ data: { actorId, category: "CATALOG", entityType: "GUIDE_ASSIGNMENT", entityId: assignment.id,
        action: "GUIDE_ASSIGNED", detail: JSON.stringify({ reason: input.reason || "Tour guide assigned", before, after: assignment }) } });
      for (const booking of bookings) {
        await tx.booking.update({ where: { id: booking.id }, data: { guideAssignmentId: assignment.id } });
        await tx.administrativeAuditEvent.create({ data: { id: randomUUID(), actorId, category: "BOOKING", entityType: "BOOKING",
          entityId: booking.id, action: "BOOKING_GUIDE_UPDATED", detail: JSON.stringify({ guideAssignmentId: assignment.id, assignmentAuditId: audit.id }) } });
      }
      return assignment;
    });
  }

  async checkConflict(input: { guideId: string; productId: string; serviceDate: string; departureLocalTime: string; excludeAssignmentId?: string | undefined }) {
    const product = await database.product.findUniqueOrThrow({ where: { id: input.productId }, include: { availabilityPolicy: true } });
    if (!product.availabilityPolicy || !product.durationMinutes) return { hasConflict: false };
    const startsAt = localDateTimeToUtc(input.serviceDate, input.departureLocalTime, product.availabilityPolicy.timeZone);
    const endsAt = new Date(startsAt.getTime() + product.durationMinutes * 60000);
    const absence = await database.guideAbsence.findFirst({ where: { guideId: input.guideId, ...overlaps(startsAt, endsAt) } });
    if (absence) return { hasConflict: true, reason: `Guide is marked unavailable: ${absence.reason}` };
    const conflicting = await database.guideAssignment.findFirst({
      where: {
        guideId: input.guideId,
        ...(input.excludeAssignmentId ? { id: { not: input.excludeAssignmentId } } : {}),
        ...overlaps(startsAt, endsAt),
      },
      include: { product: { select: { name: true } } },
    });
    if (conflicting) return { hasConflict: true, reason: `Already assigned to ${conflicting.product.name} at ${conflicting.departureLocalTime}` };
    return { hasConflict: false };
  }

  async copyDay(input: {
    fromServiceDate: string;
    toServiceDate: string;
    productId?: string | undefined;
    reason?: string | undefined;
  }, actorId: string) {
    const sourceAssignments = await database.guideAssignment.findMany({
      where: {
        serviceDate: new Date(`${input.fromServiceDate}T00:00:00Z`),
        ...(input.productId ? { productId: input.productId } : {}),
      },
    });
    const results: Array<{ productId: string; departureLocalTime: string; languageCode: string; assignmentId?: string; error?: string }> = [];
    for (const src of sourceAssignments) {
      try {
        const assignment = await this.assign({
          productId: src.productId,
          serviceDate: input.toServiceDate,
          departureLocalTime: src.departureLocalTime,
          languageCode: src.languageCode,
          guideId: src.guideId,
          reason: input.reason || "Copied day assignments",
        }, actorId);
        results.push({ productId: src.productId, departureLocalTime: src.departureLocalTime, languageCode: src.languageCode, assignmentId: assignment.id });
      } catch (err) {
        results.push({ productId: src.productId, departureLocalTime: src.departureLocalTime, languageCode: src.languageCode, error: err instanceof Error ? err.message : "Failed to copy" });
      }
    }
    return results;
  }

  async repeatWeekly(input: {
    productId: string;
    departureLocalTime: string;
    languageCode: string;
    guideId: string;
    startDate: string;
    endDate: string;
    weekdays: number[];
    reason?: string | undefined;
  }, actorId: string) {
    const start = new Date(`${input.startDate}T00:00:00Z`);
    const end = new Date(`${input.endDate}T00:00:00Z`);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) throw new Error("Invalid start or end date.");
    if (end < start) throw new Error("End date must be on or after start date.");
    if ((end.getTime() - start.getTime()) > 366 * 86400000) {
      throw new Error("Weekly schedule repeat range cannot exceed 366 days.");
    }
    if (!Array.isArray(input.weekdays) || input.weekdays.length === 0) {
      throw new Error("At least one weekday must be selected.");
    }
    const validWeekdays = [...new Set(input.weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
    if (validWeekdays.length === 0) {
      throw new Error("Invalid weekdays provided.");
    }
    const MAX_ASSIGNMENTS = 104;
    const matchingDates: string[] = [];
    let cur = new Date(start);
    while (cur <= end) {
      const dayOfWeek = cur.getUTCDay();
      if (validWeekdays.includes(dayOfWeek)) {
        matchingDates.push(cur.toISOString().slice(0, 10));
      }
      cur = new Date(cur.getTime() + 86400000);
    }
    if (matchingDates.length > MAX_ASSIGNMENTS) {
      throw new Error(`Schedule repeat generated ${matchingDates.length} assignments, exceeding maximum limit of ${MAX_ASSIGNMENTS}.`);
    }

    const results: Array<{ serviceDate: string; assignmentId?: string; error?: string }> = [];
    for (const dateStr of matchingDates) {
      try {
        const assignment = await this.assign({
          productId: input.productId,
          serviceDate: dateStr,
          departureLocalTime: input.departureLocalTime,
          languageCode: input.languageCode,
          guideId: input.guideId,
          reason: input.reason || "Repeated weekly assignments",
        }, actorId);
        results.push({ serviceDate: dateStr, assignmentId: assignment.id });
      } catch (err) {
        results.push({ serviceDate: dateStr, error: err instanceof Error ? err.message : "Failed to assign" });
      }
    }
    return results;
  }

  async getCoverage(productId: string, serviceDate: string) {
    const product = await database.product.findUniqueOrThrow({
      where: { id: productId },
      select: { guestLanguageCodes: true, guideLanguageMode: true, availabilityPolicy: true },
    });
    const window = await new ProductAvailabilityService(new PrismaProductAvailabilityRepository())
      .preview(productId, serviceDate, new Date(), true);
    const departureTimes = window.departures.length
      ? window.departures.map((d) => d.localTime)
      : (product.availabilityPolicy?.localStartTime ? [product.availabilityPolicy.localStartTime] : []);
    const assignments = await database.guideAssignment.findMany({
      where: {
        productId,
        serviceDate: new Date(`${serviceDate}T00:00:00Z`),
      },
      include: { guide: { select: { id: true, name: true, isActive: true, languageCodes: true, absences: true } } },
    });
    const rules = await readUnlimitedGuideRules(database, [productId]);
    const departures = departureTimes.map((time) => {
      const departureAssignments = assignments.filter((a) => a.departureLocalTime === time && a.guide.isActive && a.guide.languageCodes.includes(a.languageCode) &&
        !a.guide.absences.some((absence) => absence.startsAt < a.endsAt && absence.endsAt > a.startsAt));
      const assignedLanguages: { languageCode: string; guideId: string | null; guideName: string | null; assignmentId: string | null }[] = departureAssignments.map((a) => ({
        languageCode: a.languageCode,
        guideId: a.guideId,
        guideName: a.guide.name,
        assignmentId: a.id,
      }));
      for (const rule of rules) if (product.guestLanguageCodes.includes(rule.languageCode) && unlimitedGuideRuleMatches(rule, serviceDate, time)
        && !assignedLanguages.some((row) => row.languageCode === rule.languageCode)) {
        assignedLanguages.push({ languageCode: rule.languageCode, guideId: null, guideName: null, assignmentId: null });
      }
      const assignedCodes = new Set(assignedLanguages.map((a) => a.languageCode));
      const missingLanguages = product.guestLanguageCodes.filter((c) => !assignedCodes.has(c));
      return {
        localTime: time,
        assignedLanguages,
        missingLanguages,
      };
    });
    return {
      productId,
      serviceDate,
      guideLanguageMode: product.guideLanguageMode,
      configuredLanguages: product.guestLanguageCodes,
      departures,
    };
  }

  async ensureProductLanguageGuide(tx: Tx, productId: string, languageCode: string) {
    const guideName = `Tour Guide (${productId.slice(0, 8)} - ${languageCode.toUpperCase()})`;
    let guide = await (tx as typeof database).guide.findFirst({
      where: { name: guideName },
    });
    if (!guide) {
      guide = await (tx as typeof database).guide.create({
        data: {
          name: guideName,
          contact: null,
          languageCodes: [languageCode],
          isActive: true,
          notes: `Managed guide for tour ${productId} (${languageCode})`,
        },
      });
    } else if (!guide.isActive || !guide.languageCodes.includes(languageCode)) {
      guide = await (tx as typeof database).guide.update({
        where: { id: guide.id },
        data: {
          isActive: true,
          languageCodes: Array.from(new Set([...guide.languageCodes, languageCode])),
        },
      });
    }
    return guide.id;
  }

  async applyScheduleRule(input: {
    productId: string;
    languageCode: string;
    weekdays?: number[] | undefined;
    specificDates?: string[] | undefined;
    startDate?: string | undefined;
    endDate?: string | undefined;
    unlimited?: boolean | undefined;
    departureLocalTimes?: string[] | undefined;
    reason?: string | undefined;
  }, actorId: string) {
    return database.$transaction(async (tx) => {
      const product = await tx.product.update({
        where: { id: input.productId },
        data: { updatedAt: new Date() },
        include: { availabilityPolicy: true, departureRules: { where: { isActive: true } } },
      });
      if (!product.availabilityPolicy || !product.durationMinutes) {
        throw new GuideConflictError("Configure the tour schedule and duration in Seasons & tour time slots first.");
      }
      if (!product.guestLanguageCodes.includes(input.languageCode)) {
        throw new GuideConflictError("Choose a language configured for this tour.");
      }

      let departureTimes: string[] = [];
      if (input.departureLocalTimes && input.departureLocalTimes.length > 0) {
        departureTimes = input.departureLocalTimes;
      } else if (product.departureRules.length > 0) {
        departureTimes = [...new Set(product.departureRules.map((r) => r.localTime))].sort();
      } else if (product.availabilityPolicy.localStartTime) {
        departureTimes = [product.availabilityPolicy.localStartTime];
      } else {
        departureTimes = ["09:00"];
      }

      const configuredTimes = product.departureRules.length ? product.departureRules.map((row) => row.localTime)
        : product.availabilityPolicy.localStartTime ? [product.availabilityPolicy.localStartTime] : [];
      if (departureTimes.some((time) => !configuredTimes.includes(time))) throw new GuideConflictError("Choose a tour time slot configured for this tour.");
      if (input.unlimited) {
        if (input.endDate || input.specificDates?.length || !input.weekdays?.length) throw new GuideConflictError("Choose weekdays without an end date for an unlimited schedule.");
        const startDate = input.startDate ?? new Date().toISOString().slice(0, 10);
        for (const weekday of new Set(input.weekdays)) for (const departureLocalTime of new Set(departureTimes)) {
          await saveUnlimitedGuideRule(tx, { productId: product.id, languageCode: input.languageCode, weekday, departureLocalTime, startDate });
        }
        await tx.administrativeAuditEvent.create({ data: { actorId, category: "CATALOG", entityType: "PRODUCT", entityId: product.id,
          action: "GUIDE_SCHEDULE_APPLIED", detail: JSON.stringify({ languageCode: input.languageCode, unlimited: true,
            startDate, weekdays: input.weekdays, departureTimes, reason: input.reason || "Unlimited language schedule applied" }) } });
        return { unlimited: true, appliedCount: 0, datesCount: 0, languageCode: input.languageCode, departureTimes };
      }
      if (input.startDate && input.endDate && (input.endDate < input.startDate || Date.parse(input.endDate) - Date.parse(input.startDate) > 366 * 86400000)) {
        throw new GuideConflictError("Choose a schedule range of at most one year, or select Unlimited.");
      }
      const guideId = await this.ensureProductLanguageGuide(tx as unknown as Tx, input.productId, input.languageCode);

      const dates: string[] = [];
      if (input.specificDates && input.specificDates.length > 0) {
        for (const d of input.specificDates) {
          if (!dates.includes(d)) dates.push(d);
        }
      } else {
        const weekdays = input.weekdays && input.weekdays.length > 0 ? input.weekdays : [0];
        const nowStr = new Date().toISOString().slice(0, 10);
        const startStr = input.startDate && input.startDate >= nowStr ? input.startDate : nowStr;
        const defaultEnd = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);
        const endStr = input.endDate ?? defaultEnd;
        if (endStr < startStr || Date.parse(endStr) - Date.parse(startStr) > 366 * 86400000) throw new GuideConflictError("Choose a schedule range of at most one year, or select Unlimited.");
        const start = new Date(`${startStr}T00:00:00Z`);
        const end = new Date(`${endStr}T00:00:00Z`);
        let cur = new Date(start);
        let count = 0;
        while (cur <= end && count < 400) {
          if (weekdays.includes(cur.getUTCDay())) {
            dates.push(cur.toISOString().slice(0, 10));
          }
          cur = new Date(cur.getTime() + 86400000);
          count++;
        }
      }

      let appliedCount = 0;
      const now = new Date();
      for (const serviceDate of dates) {
        for (const departureLocalTime of departureTimes) {
          const startsAt = localDateTimeToUtc(serviceDate, departureLocalTime, product.availabilityPolicy.timeZone);
          const endsAt = new Date(startsAt.getTime() + product.durationMinutes * 60000);
          if (startsAt <= now) continue;

          const key = {
            productId: input.productId,
            serviceDate: new Date(`${serviceDate}T00:00:00Z`),
            departureLocalTime,
            languageCode: input.languageCode,
          };

          const existing = await tx.guideAssignment.findUnique({ where: { productId_serviceDate_departureLocalTime_languageCode: key },
            include: { _count: { select: { bookings: true } } } });
          if (existing && existing._count.bookings > 0) { appliedCount++; continue; }
          const assignment = await tx.guideAssignment.upsert({
            where: { productId_serviceDate_departureLocalTime_languageCode: key },
            create: { ...key, guideId, startsAt, endsAt },
            update: { guideId, startsAt, endsAt },
          });

          await tx.booking.updateMany({
            where: {
              productId: input.productId,
              serviceDate: key.serviceDate,
              guestLanguageCode: input.languageCode,
              OR: [
                { departureLocalTime },
                ...(product.availabilityPolicy.localStartTime === departureLocalTime ? [{ departureLocalTime: null }] : []),
              ],
            },
            data: { guideAssignmentId: assignment.id },
          });

          appliedCount++;
        }
      }

      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          category: "CATALOG",
          entityType: "PRODUCT",
          entityId: input.productId,
          action: "GUIDE_SCHEDULE_APPLIED",
          detail: JSON.stringify({
            languageCode: input.languageCode,
            appliedCount,
            datesCount: dates.length,
            departureTimes,
            weekdays: input.weekdays ?? null,
            specificDates: dates,
            startDate: dates[0] ?? null,
            endDate: dates.at(-1) ?? null,
            unlimited: false,
            reason: input.reason || "Tour guide schedule applied",
          }),
        },
      });

      return {
        appliedCount,
        datesCount: dates.length,
        languageCode: input.languageCode,
        departureTimes,
      };
    });
  }

  async deleteSchedule(input: {
    productId: string;
    languageCode?: string | undefined;
    weekdays?: number[] | undefined;
    departureLocalTime?: string | undefined;
    fromDate?: string | undefined;
    toDate?: string | undefined;
    specificDate?: string | undefined;
    reason?: string | undefined;
  }, actorId: string) {
    return database.$transaction(async (tx) => {
      await tx.product.update({ where: { id: input.productId }, data: { updatedAt: new Date() } });
      const fromStr = input.fromDate ?? new Date().toISOString().slice(0, 10);
      const where: {
        productId: string;
        serviceDate: { gte: Date; lte?: Date };
        languageCode?: string;
        departureLocalTime?: string;
      } = {
        productId: input.productId,
        serviceDate: {
          gte: new Date(`${fromStr}T00:00:00Z`),
          ...(input.toDate ? { lte: new Date(`${input.toDate}T00:00:00Z`) } : {}),
        },
        ...(input.languageCode ? { languageCode: input.languageCode } : {}),
        ...(input.departureLocalTime ? { departureLocalTime: input.departureLocalTime } : {}),
      };
      if (input.specificDate) {
        where.serviceDate = {
          gte: new Date(`${input.specificDate}T00:00:00Z`),
          lte: new Date(`${input.specificDate}T00:00:00Z`),
        };
      }

      const candidates = await tx.guideAssignment.findMany({
        where,
        include: {
          _count: { select: { bookings: true } },
        },
      });

      const matching = candidates.filter((item) => {
        if (input.weekdays && input.weekdays.length > 0) {
          return input.weekdays.includes(item.serviceDate.getUTCDay());
        }
        return true;
      });

      const toDelete = matching.filter((item) => item._count.bookings === 0);
      const retained = matching.filter((item) => item._count.bookings > 0);

      if (toDelete.length > 0) {
        await tx.guideAssignment.deleteMany({
          where: { id: { in: toDelete.map((item) => item.id) } },
        });
      }

      const rules = (await readUnlimitedGuideRules(tx, [input.productId])).filter((rule) =>
        (!input.languageCode || rule.languageCode === input.languageCode)
        && (!input.departureLocalTime || rule.departureLocalTime === input.departureLocalTime)
        && (!input.weekdays?.length || input.weekdays.includes(rule.weekday))
        && (!input.specificDate || new Date(input.specificDate).getUTCDay() === rule.weekday));
      for (const rule of rules) {
        if (!input.specificDate && !input.fromDate && !input.toDate) await removeUnlimitedGuideRule(tx, rule);
        else await excludeUnlimitedGuideRule(tx, rule, { startDate: input.specificDate ?? fromStr, endDate: input.specificDate ?? input.toDate ?? null });
      }
      const rulesChanged = rules.length;
      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          category: "CATALOG",
          entityType: "PRODUCT",
          entityId: input.productId,
          action: "GUIDE_SCHEDULE_REMOVED",
          detail: JSON.stringify({
            languageCode: input.languageCode,
            rulesChanged,
            deletedCount: toDelete.length,
            retainedCount: retained.length,
            reason: input.reason || "Tour guide schedule removed",
          }),
        },
      });

      return {
        rulesChanged,
        deletedCount: toDelete.length,
        retainedCount: retained.length,
      };
    });
  }

  async deleteAssignment(id: string, actorId: string) {
    return database.$transaction(async (tx) => {
      const assignment = await tx.guideAssignment.findUnique({
        where: { id },
        include: { _count: { select: { bookings: true } } },
      });
      if (!assignment) {
        throw new GuideConflictError("Assignment not found.");
      }
      if (assignment._count.bookings > 0) {
        throw new GuideConflictError("Cannot delete an assignment with active bookings.");
      }
      await tx.guideAssignment.delete({ where: { id } });
      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          category: "CATALOG",
          entityType: "GUIDE_ASSIGNMENT",
          entityId: id,
          action: "GUIDE_ASSIGNMENT_DELETED",
          detail: JSON.stringify({ assignment }),
        },
      });
      return { success: true };
    });
  }

  async getScheduleOverview(productId: string) {
    const product = await database.product.findUniqueOrThrow({
      where: { id: productId },
      select: {
        id: true,
        guestLanguageCodes: true,
        guideLanguageMode: true,
        availabilityPolicy: { select: { localStartTime: true, timeZone: true } },
        departureRules: { where: { isActive: true }, select: { localTime: true } },
      },
    });

    const departureTimes = product.departureRules.length > 0
      ? [...new Set(product.departureRules.map((r) => r.localTime))].sort()
      : product.availabilityPolicy?.localStartTime
        ? [product.availabilityPolicy.localStartTime]
        : ["09:00"];

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const upcomingAssignments = await database.guideAssignment.findMany({
      where: {
        productId,
        serviceDate: { gte: today },
      },
      orderBy: [{ serviceDate: "asc" }, { departureLocalTime: "asc" }],
      include: {
        _count: { select: { bookings: true } },
      },
    });

    const byLanguage: Record<string, {
      languageCode: string;
      totalCount: number;
      weekdays: Set<number>;
      departureTimes: Set<string>;
      firstDate: string | null;
      lastDate: string | null;
      dates: string[];
    }> = {};

    for (const lang of product.guestLanguageCodes) {
      byLanguage[lang] = {
        languageCode: lang,
        totalCount: 0,
        weekdays: new Set<number>(),
        departureTimes: new Set<string>(),
        firstDate: null,
        lastDate: null,
        dates: [],
      };
    }

    for (const a of upcomingAssignments) {
      const lang = a.languageCode;
      if (!byLanguage[lang]) {
        byLanguage[lang] = {
          languageCode: lang,
          totalCount: 0,
          weekdays: new Set<number>(),
          departureTimes: new Set<string>(),
          firstDate: null,
          lastDate: null,
          dates: [],
        };
      }
      const entry = byLanguage[lang]!;
      entry.totalCount++;
      const dayOfWeek = a.serviceDate.getUTCDay();
      entry.weekdays.add(dayOfWeek);
      entry.departureTimes.add(a.departureLocalTime);
      const dateStr = a.serviceDate.toISOString().slice(0, 10);
      if (!entry.firstDate) entry.firstDate = dateStr;
      entry.lastDate = dateStr;
      if (!entry.dates.includes(dateStr) && entry.dates.length < 30) {
        entry.dates.push(dateStr);
      }
    }

    const rules = await readUnlimitedGuideRules(database, [productId]);
    const activeRules = rules.filter((rule) => unlimitedGuideRulePeriods(rule, today.toISOString().slice(0, 10)).length > 0);
    const summaries = summarizePartnerGuideSchedules(upcomingAssignments, activeRules).get(productId) ?? [];
    for (const rule of activeRules) {
      const entry = byLanguage[rule.languageCode];
      if (!entry) continue;
      entry.weekdays.add(rule.weekday); entry.departureTimes.add(rule.departureLocalTime);
      if (!entry.firstDate || rule.startDate < entry.firstDate) entry.firstDate = rule.startDate;
    }
    const schedules = Object.values(byLanguage).map((entry) => ({
      languageCode: entry.languageCode,
      patterns: summaries.find((summary) => summary.languageCode === entry.languageCode)?.patterns ?? [],
      unlimited: activeRules.some((rule) => rule.languageCode === entry.languageCode && unlimitedGuideRulePeriods(rule).some((period) => period.endDate === null)),
      totalCount: entry.totalCount,
      weekdays: Array.from(entry.weekdays).sort((a, b) => a - b),
      departureTimes: Array.from(entry.departureTimes).sort(),
      firstDate: entry.firstDate,
      lastDate: entry.lastDate,
      sampleDates: entry.dates,
    }));

    return {
      productId,
      guideLanguageMode: product.guideLanguageMode,
      configuredLanguages: product.guestLanguageCodes,
      departures: departureTimes,
      schedules,
      totalUpcomingAssignments: upcomingAssignments.length,
    };
  }
}
