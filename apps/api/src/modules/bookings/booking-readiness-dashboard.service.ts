import { createHash } from "node:crypto";
import { z } from "zod";
import { database, databaseSchemaSql } from "../../database.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { frozenRequirements, projectBookingReadiness } from "./booking-requirements.service.js";
import { ReadinessInvalidInputError, readinessFreshness } from "./booking-readiness-work.js";

export class ReadinessDashboardInputError extends Error {}
export class ReadinessDashboardChangedError extends Error {}
export class ReadinessDashboardLimitError extends Error {}
export const readinessDashboardFilters = z.object({
  period: z.enum(["TODAY", "TOMORROW", "NEXT_7_DAYS", "OVERDUE", "COMPLETED", "DIAGNOSTICS"]).default("NEXT_7_DAYS"),
  partnerId: z.uuid().optional(), productId: z.uuid().optional(),
  missing: z.enum(["DOCUMENT", "ROOM_NUMBER", "HOTEL_NAME"]).optional(), documentCode: z.string().trim().min(1).max(80).optional(),
  status: z.enum(["PENDING", "READY", "READY_WITH_WAIVER", "NOT_READY"]).optional(),
  freshness: z.enum(["CURRENT", "PENDING", "RETRY", "ATTENTION", "UNVERIFIED"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().max(2500).optional(),
}).strict();
type Filters = z.infer<typeof readinessDashboardFilters>;
const cursorSchema = z.object({ asOf: z.iso.datetime(), filter: z.string().length(64), digest: z.string().length(64),
  rank: z.number().int(), departure: z.string(), id: z.uuid() }).strict();
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const select = {
  id: true, officialReference: true, version: true, productId: true, partnerCompanyId: true,
  approvalStatus: true, exceptionStatus: true, completionStatus: true, readinessStatus: true,
  readinessInputRevision: true, readinessEvaluatedRevision: true, readinessEvaluatedAt: true,
  serviceStartsAt: true, serviceEndsAt: true, serviceDate: true, departureLocalTime: true,
  adultCount: true, childCount: true, infantCount: true, passengers: true, pickupHotelName: true, roomNumber: true, partyRevision: true,
  commercialSnapshot: { select: { details: true } }, commercialRevisions: { ...latestCommercialRevision, select: { details: true } },
  product: { select: { name: true, availabilityPolicy: { select: { timeZone: true, localStartTime: true } } } },
  partnerCompany: { select: { legalName: true } }, requirementWaivers: { select: { requirementKey: true, partyRevision: true } },
  readinessWork: { select: { status: true, nextAttemptAt: true, attempts: true, lastErrorCode: true } },
  documents: { where: { deletedAt: null, reviewStatus: "APPROVED" as const }, select: { requirementId: true, passengerOrdinal: true, purgeClaimedAt: true, purgedAt: true } },
} as const;
function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function offsetDay(day: string, offset: number) { return new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10); }
export type ReadinessDashboardRow = {
  id: string; reference: string | null; product: { id: string | null; name: string | null }; partner: { id: string; name: string };
  serviceDate: string | null; departureLocalTime: string | null; departure: string | null; serviceEnd: string | null; timeZone: string | null;
  status: string | null; persistedStatus: string; freshness: ReturnType<typeof readinessFreshness>;
  missing: ReturnType<typeof projectBookingReadiness>["missing"]; waiverKeys: string[]; deadline: string | null;
  urgency: string; evidenceIssue: string | null; completed: boolean;
};
type Ranked = { rank: number; departure: string; id: string; row: ReadinessDashboardRow };
function compare(a: Pick<Ranked, "rank" | "departure" | "id">, b: Pick<Ranked, "rank" | "departure" | "id">) {
  return a.rank - b.rank || a.departure.localeCompare(b.departure) || a.id.localeCompare(b.id);
}
export class BookingReadinessDashboardService {
  async list(input: Filters, at = new Date()) {
    const parsedInput = readinessDashboardFilters.safeParse(input);
    if (!parsedInput.success) throw new ReadinessDashboardInputError("The readiness filters are invalid.");
    const filters = parsedInput.data, { cursor: _cursor, limit: _limit, ...population } = filters, filter = hash(population);
    let boundary: z.infer<typeof cursorSchema> | undefined;
    if (filters.cursor) {
      try { boundary = cursorSchema.parse(JSON.parse(Buffer.from(filters.cursor, "base64url").toString("utf8"))); }
      catch { throw new ReadinessDashboardInputError("The readiness cursor is invalid."); }
      if (boundary.filter !== filter || Date.parse(boundary.asOf) > at.getTime() + 5000) throw new ReadinessDashboardInputError("Refresh readiness after changing filters.");
    }
    const asOf = boundary ? new Date(boundary.asOf) : at;
    return database.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const metrics = { today: 0, tomorrow: 0, ready: 0, followUp: 0, overdue: 0, pending: 0, retryAttention: 0, completedMissing: 0 };
      const diagnostics = { missingFrozenPolicy: 0, invalidFrozenPolicy: 0, missingFrozenTiming: 0 };
      const digest = createHash("sha256"), selected: Ranked[] = [];
      // Request-local reuse stays inside the same RepeatableRead snapshot. Never cache
      // mutable policies or readiness projections between requests.
      const fallbackByProduct = new Map<string, (Parameters<typeof projectBookingReadiness>[1][number] & { productId: string })[]>();
      const dayFormats = new Map<string, Intl.DateTimeFormat>(), timeFormats = new Map<string, Intl.DateTimeFormat>();
      const todayByZone = new Map<string, string | null>();
      function localDay(date: Date, zone: string) {
        let formatter = dayFormats.get(zone);
        if (!formatter) { formatter = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }); dayFormats.set(zone, formatter); }
        return formatter.format(date);
      }
      function todayInZone(zone: string) {
        if (!todayByZone.has(zone)) {
          try { todayByZone.set(zone, localDay(asOf, zone)); } catch { todayByZone.set(zone, null); }
        }
        return todayByZone.get(zone) ?? null;
      }
      function localTime(date: Date, zone: string) {
        let formatter = timeFormats.get(zone);
        if (!formatter) { formatter = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); timeFormats.set(zone, formatter); }
        return formatter.format(date);
      }
      let scanCursor: string | undefined, inspected = 0, total = 0;
      const eligible = { approvalStatus: "CONFIRMED" as const, exceptionStatus: "NONE" as const,
        ...(filters.partnerId ? { partnerCompanyId: filters.partnerId } : {}), ...(filters.productId ? { productId: filters.productId } : {}) };
      // Scan lightweight evidence in bounded batches. Only hydrate documents,
      // waivers and operational relations for potentially relevant bookings.
      // A large, unrelated history must not disable a small current-period view.
      while (true) {
        const evidence = await tx.booking.findMany({ where: { ...eligible,
          ...(scanCursor ? { id: { gt: scanCursor } } : {}) }, select: {
          id: true, version: true, updatedAt: true, completionStatus: true, readinessStatus: true,
          readinessInputRevision: true, readinessEvaluatedRevision: true,
          serviceStartsAt: true, serviceEndsAt: true,
        }, orderBy: { id: "asc" }, take: 1000 });
        if (!evidence.length) break;
        inspected += evidence.length;
        // Only fetch diagnostic evidence for IDs that passed Prisma's access scope.
        // The latest revision takes precedence over the initial confirmation.
        const frozen = await tx.$queryRawUnsafe<{ id: string; requirements: unknown; zone: unknown }[]>(`
          SELECT ids.id, frozen.details->'requirements' AS requirements,
            frozen.details->'serviceTiming'->'timeZone' AS zone
          FROM unnest($1::uuid[]) ids(id)
          LEFT JOIN ${databaseSchemaSql}.booking_commercial_snapshots initial ON initial.booking_id=ids.id
          LEFT JOIN LATERAL (
            SELECT details FROM ${databaseSchemaSql}.booking_commercial_revisions
            WHERE booking_id=ids.id ORDER BY booking_version DESC LIMIT 1
          ) revision ON TRUE
          CROSS JOIN LATERAL (SELECT coalesce(revision.details, initial.details) AS details) frozen
        `, evidence.map(booking => booking.id));
        const frozenById = new Map(frozen.map(policy => [policy.id, policy]));
        const candidates = evidence.filter(booking => {
          const policy = frozenById.get(booking.id);
          digest.update(JSON.stringify([booking, policy]));
          const zone = typeof policy?.zone === "string" ? policy.zone : null;
          if (!frozenRequirements.safeParse({ requirements: policy?.requirements }).success || !zone || todayInZone(zone) === null || !booking.serviceStartsAt || !booking.serviceEndsAt) return true;
          if (booking.completionStatus === "COMPLETED") return !["READY", "READY_WITH_WAIVER"].includes(booking.readinessStatus) || booking.readinessInputRevision !== booking.readinessEvaluatedRevision;
          // Nine UTC days safely contain seven local service days at every UTC offset,
          // plus every already-passed requirement deadline. Exact classification follows.
          return booking.serviceStartsAt.getTime() < asOf.getTime() + 9 * 86400000;
        });
        const bookings = candidates.length ? await tx.booking.findMany({ where: { ...eligible, id: { in: candidates.map(row => row.id) } }, select, orderBy: { id: "asc" } }) : [];
        const policies = new Map(bookings.map(booking => {
          const details = record(effectiveCommercialSnapshot(booking)?.details);
          return [booking.id, { details, requirements: frozenRequirements.safeParse(details) }] as const;
        }));
        const fallbackProducts = [...new Set(bookings.filter(booking => !policies.get(booking.id)!.requirements.success).map(booking => booking.productId).filter((id): id is string => Boolean(id) && !fallbackByProduct.has(id!)))];
        const fallback = fallbackProducts.length ? await tx.productDocumentRequirement.findMany({ where: { productId: { in: fallbackProducts },
          isActive: true, visibility: "PARTNER_AND_PLATFORM", OR: [{ scope: "BOOKING", isRequired: true }, { scope: "PASSENGER" }] },
          select: { productId: true, id: true, code: true, title: true, scope: true, adultRequirement: true, childRequirement: true, infantRequirement: true } }) : [];
        for (const id of fallbackProducts) fallbackByProduct.set(id, []);
        for (const item of fallback) fallbackByProduct.get(item.productId)!.push(item);
        for (const booking of bookings) {
          const { details, requirements } = policies.get(booking.id)!;
          const timing = record(details["serviceTiming"]);
          let zone = typeof timing["timeZone"] === "string" ? timing["timeZone"] : null;
          if (zone && todayInZone(zone) === null) zone = null;
          const evidenceIssue = !requirements.success ? "requirements" in details ? "INVALID_FROZEN_POLICY" : "MISSING_FROZEN_POLICY"
            : !zone || !booking.serviceStartsAt || !booking.serviceEndsAt ? "MISSING_FROZEN_TIMING" : null;
          let projection: ReturnType<typeof projectBookingReadiness> | null = null;
          try { projection = projectBookingReadiness(booking, booking.productId ? fallbackByProduct.get(booking.productId) ?? [] : [],
            booking.documents.filter(file => booking.completionStatus === "COMPLETED" || !file.purgeClaimedAt && !file.purgedAt), asOf); }
          catch (error) { if (!(error instanceof ReadinessInvalidInputError)) throw error; }
          const departure = booking.serviceStartsAt, completed = booking.completionStatus === "COMPLETED";
          // Evidence gaps are diagnostics, never asserted missing-requirement errors.
          const trusted = !evidenceIssue && projection !== null;
          const missing = trusted ? projection!.missing : [];
          const freshness = projection?.freshness ?? readinessFreshness(booking, asOf);
          const today = zone ? todayInZone(zone) : null, serviceDay = zone && departure ? localDay(departure, zone) : null;
          const withinSeven = Boolean(today && serviceDay && serviceDay >= today && serviceDay < offsetDay(today, 7));
          const deadline = trusted ? projection!.deadline : null;
          const overdue = Boolean(trusted && !completed && missing.length && deadline && deadline <= asOf);
          const activePopulation = trusted && !completed && (withinSeven || overdue);
          if (activePopulation) {
            if (serviceDay === today) metrics.today++;
            if (today && serviceDay === offsetDay(today, 1)) metrics.tomorrow++;
            if (missing.length) metrics.followUp++;
            if (!missing.length && freshness.status === "CURRENT") metrics.ready++;
            if (overdue) metrics.overdue++;
            if (["PENDING", "UNVERIFIED"].includes(freshness.status)) metrics.pending++;
            if (["RETRY", "ATTENTION"].includes(freshness.status)) metrics.retryAttention++;
          }
          if (trusted && completed && missing.length) metrics.completedMissing++;
          if (evidenceIssue === "MISSING_FROZEN_POLICY") diagnostics.missingFrozenPolicy++;
          if (evidenceIssue === "INVALID_FROZEN_POLICY") diagnostics.invalidFrozenPolicy++;
          if (evidenceIssue === "MISSING_FROZEN_TIMING") diagnostics.missingFrozenTiming++;
          const urgency = evidenceIssue ? "EVIDENCE_REVIEW" : completed ? "COMPLETED" : departure && departure <= asOf ? "DEPARTURE_PASSED"
            : overdue ? "DEADLINE_PASSED" : deadline && deadline.getTime() - asOf.getTime() <= 24 * 3600000 ? "NEAR_DEADLINE" : "WITHIN_WINDOW";
          const row: ReadinessDashboardRow = { id: booking.id, reference: booking.officialReference,
            product: { id: booking.productId, name: booking.product?.name ?? null }, partner: { id: booking.partnerCompanyId, name: booking.partnerCompany.legalName },
            serviceDate: serviceDay, departureLocalTime: zone && departure ? localTime(departure, zone) : null,
            departure: departure?.toISOString() ?? null, serviceEnd: booking.serviceEndsAt?.toISOString() ?? null, timeZone: zone,
            status: trusted ? projection!.status : null, persistedStatus: booking.readinessStatus, freshness,
            missing, waiverKeys: trusted ? projection!.waivers.map(item => item.requirementKey) : [], deadline: deadline?.toISOString() ?? null, urgency, evidenceIssue, completed };
          digest.update(JSON.stringify(row));
          const matchesPeriod = filters.period === "DIAGNOSTICS" ? Boolean(evidenceIssue) : trusted && (filters.period === "COMPLETED" ? completed && missing.length > 0
            : !completed && (filters.period === "OVERDUE" ? overdue : filters.period === "TODAY" ? serviceDay === today
              : filters.period === "TOMORROW" ? Boolean(today && serviceDay === offsetDay(today, 1)) : withinSeven));
          if (!matchesPeriod || filters.status && row.status !== filters.status || filters.freshness && freshness.status !== filters.freshness ||
            filters.missing && !missing.some(item => item.kind === filters.missing) || filters.documentCode && !missing.some(item => item.kind === "DOCUMENT" && item.code === filters.documentCode)) continue;
          total++;
          const candidate = { rank: evidenceIssue ? 6 : completed ? 5 : urgency === "DEPARTURE_PASSED" && missing.length ? 0 : overdue ? 1 : ["RETRY", "ATTENTION"].includes(freshness.status) ? 2 : missing.length ? 3 : 4,
            departure: row.departure ?? "9999", id: row.id, row };
          if (!boundary || compare(candidate, boundary) > 0) {
            selected.push(candidate); selected.sort(compare);
            if (selected.length > filters.limit + 1) selected.pop();
          }
        }
        scanCursor = evidence.at(-1)!.id;
      }
      const fingerprint = digest.digest("hex");
      if (boundary && boundary.digest !== fingerprint) throw new ReadinessDashboardChangedError("Readiness changed since this page was loaded. Refresh the list to continue.");
      const page = selected.slice(0, filters.limit), last = page.at(-1);
      return { items: page.map(item => item.row), total, metrics, diagnostics, asOf: asOf.toISOString(), pageSize: filters.limit,
        populations: { active: "Eligible confirmed Bookings within the next seven local service days or overdue; cancelled bookings excluded.",
          completed: "Eligible completed Bookings with trustworthy frozen policy and timing.", diagnostics: "Evidence gaps requiring review; not proven missing requirements." },
        nextCursor: selected.length > filters.limit && last ? Buffer.from(JSON.stringify({ asOf: asOf.toISOString(), filter, digest: fingerprint,
          rank: last.rank, departure: last.departure, id: last.id })).toString("base64url") : null, inspected };
    }, { isolationLevel: "RepeatableRead", timeout: 20000 });
  }
}
