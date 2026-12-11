import { database } from "../../database.js";

import type { ProductStatus } from "./product-catalog.repository.js";
import { AvailabilityConflictError, type AvailabilityConfig, type AvailabilityConfigInput, type AvailabilityMutation,
  type ProductAvailabilityRepository, type StopSellEvent } from "./product-availability.service.js";

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function asDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

type StopSellRow = Readonly<{
  id: string; productId: string; serviceDate: Date; localTime: string | null;
  isStopped: boolean; reason: string; actorId: string; createdAt: Date;
}>;

function mapStopSell(row: StopSellRow): StopSellEvent {
  return { ...row, serviceDate: dateOnly(row.serviceDate) };
}

export class PrismaProductAvailabilityRepository implements ProductAvailabilityRepository {
  constructor(private readonly reads: Pick<typeof database, "product" | "productStopSellEvent" | "platformDateStopSell"> = database) {}

  async product(productId: string): Promise<Readonly<{ status: ProductStatus; bookingCutoffMinutes: number | null }> | null> {
    return this.reads.product.findUnique({
      where: { id: productId }, select: { status: true, bookingCutoffMinutes: true },
    });
  }

  async inspect(productId: string): Promise<AvailabilityConfig | null> {
    const product = await this.reads.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        status: true,
        bookingCutoffMinutes: true,
        availabilityPolicy: true,
        operatingSeasons: { orderBy: [{ startDate: "asc" }, { id: "asc" }] },
        dateOverrides: { orderBy: { serviceDate: "asc" } },
        departureRules: { orderBy: [{ startDate: "asc" }, { localTime: "asc" }] },
        departureExceptions: { orderBy: [{ serviceDate: "asc" }, { localTime: "asc" }] },
      },
    });
    if (!product?.availabilityPolicy) return null;
    const policy = product.availabilityPolicy;
    return {
      productId: product.id,
      productStatus: product.status,
      bookingCutoffMinutes: product.bookingCutoffMinutes,
      updatedAt: policy.updatedAt.toISOString(),
      policy: {
        serviceMode: policy.serviceMode,
        timeZone: policy.timeZone,
        localStartTime: policy.localStartTime,
        minLeadMinutes: policy.minLeadMinutes,
        maxAdvanceDays: policy.maxAdvanceDays,
        onRequestDefault: policy.onRequestDefault,
        isSuspended: policy.isSuspended,
        capacityMode: policy.capacityMode,
        defaultCapacity: policy.defaultCapacity,
        fewLeftThreshold: policy.fewLeftThreshold,
      },
      seasons: product.operatingSeasons.map((season) => ({
        startDate: dateOnly(season.startDate),
        endDate: season.endDate ? dateOnly(season.endDate) : null,
        weekdays: season.weekdays,
        isActive: season.isActive,
      })),
      dateOverrides: product.dateOverrides.map((override) => ({
        serviceDate: dateOnly(override.serviceDate),
        state: override.state,
        capacityLimit: override.capacityLimit,
        reason: override.reason,
      })),
      departureRules: product.departureRules.map((rule) => ({
        startDate: dateOnly(rule.startDate),
        endDate: rule.endDate ? dateOnly(rule.endDate) : null,
        weekdays: rule.weekdays,
        localTime: rule.localTime,
        capacityLimit: rule.capacityLimit,
        onRequest: rule.onRequest,
        isActive: rule.isActive,
      })),
      departureExceptions: product.departureExceptions.map((exception) => ({
        serviceDate: dateOnly(exception.serviceDate),
        localTime: exception.localTime,
        state: exception.state,
        capacityLimit: exception.capacityLimit,
        reason: exception.reason,
      })),
    };
  }

  async replace(productId: string, input: AvailabilityConfigInput, mutation: AvailabilityMutation = {}): Promise<AvailabilityConfig> {
    await database.$transaction(async (transaction) => {
      // Serialize schedule edits with holds and stop-sell; never invalidate an existing reservation.
      const product = await transaction.product.update({ where: { id: productId }, data: { updatedAt: new Date() }, select: { status: true } });
      // Archived products can change availability
      const previous = await transaction.productAvailabilityPolicy.findUnique({ where: { productId } });
      const previousConfig=await new PrismaProductAvailabilityRepository(transaction).inspect(productId);
      if (mutation.expectedUpdatedAt && previous?.updatedAt.toISOString() !== mutation.expectedUpdatedAt) {
        throw new AvailabilityConflictError("Availability changed while you were editing. Refresh and try again.");
      }
      if (product.status === "PUBLISHED" &&
        (!mutation.expectedUpdatedAt || !mutation.context?.actorId || (mutation.context.reason?.length ?? 0) < 5)) {
        throw new AvailabilityConflictError("Live availability changes require the current configuration version and a recorded reason.");
      }
      if (previous && input.policy.isSuspended !== previous.isSuspended) {
        throw new AvailabilityConflictError("Use the suspension action to pause or resume service with a reason.");
      }
      const cancelledDays = await transaction.productDateOverride.findMany({ where: { productId, state: "CANCELLED" }, select: { serviceDate: true } });
      const cancelledDepartures = await transaction.productDepartureException.findMany({ where: { productId, state: "CANCELLED" }, select: { serviceDate: true, localTime: true } });
      if (input.dateOverrides.some((item) => item.state === "CANCELLED" && !cancelledDays.some((old) => dateOnly(old.serviceDate) === item.serviceDate)) ||
        input.departureExceptions.some((item) => item.state === "CANCELLED" && !cancelledDepartures.some((old) => dateOnly(old.serviceDate) === item.serviceDate && old.localTime === item.localTime))) {
        throw new AvailabilityConflictError("Use Cancel Tour Time Slot to review and notify affected bookings before cancelling service.");
      }
      if (previous && (previous.serviceMode !== input.policy.serviceMode ||
        previous.timeZone !== input.policy.timeZone || previous.localStartTime !== input.policy.localStartTime ||
        previous.capacityMode !== input.policy.capacityMode &&
          !([previous.capacityMode, input.policy.capacityMode].every((mode) => mode === "UNLIMITED" || mode === "GUESTS")))) {
        const active = await transaction.capacityReservation.count({ where: { productId, status: { in: ["HELD", "CONFIRMED"] } } });
        if (active) throw new AvailabilityConflictError("Existing reservations require the same service mode, time zone, start time, and capacity unit.");
      }
      const now = new Date();
      const updatedAt = previous && previous.updatedAt >= now ? new Date(previous.updatedAt.getTime() + 1) : now;
      await transaction.productAvailabilityPolicy.upsert({
        where: { productId },
        create: { productId, ...input.policy },
        update: { ...input.policy, updatedAt },
      });
      await transaction.productOperatingSeason.deleteMany({ where: { productId } });
      await transaction.productDateOverride.deleteMany({ where: { productId } });
      await transaction.productDepartureRule.deleteMany({ where: { productId } });
      await transaction.productDepartureException.deleteMany({ where: { productId } });
      if (input.seasons.length) {
        await transaction.productOperatingSeason.createMany({
          data: input.seasons.map((season) => ({
            productId, ...season,
            weekdays: [...season.weekdays],
            startDate: asDate(season.startDate), endDate: season.endDate ? asDate(season.endDate) : null,
          })),
        });
      }
      if (input.dateOverrides.length) {
        await transaction.productDateOverride.createMany({
          data: input.dateOverrides.map((override) => ({
            productId, ...override, serviceDate: asDate(override.serviceDate),
          })),
        });
      }
      if (input.departureRules.length) {
        await transaction.productDepartureRule.createMany({
          data: input.departureRules.map((rule) => ({
            productId, ...rule,
            weekdays: [...rule.weekdays],
            startDate: asDate(rule.startDate), endDate: rule.endDate ? asDate(rule.endDate) : null,
          })),
        });
      }
      if (input.departureExceptions.length) {
        await transaction.productDepartureException.createMany({
          data: input.departureExceptions.map((exception) => ({
            productId, ...exception, serviceDate: asDate(exception.serviceDate),
          })),
        });
      }
      await transaction.administrativeAuditEvent.create({ data: {
        actorId: mutation.context?.actorId ?? null, requestId: mutation.context?.requestId ?? null,
        category: "CATALOG", entityType: "PRODUCT", entityId: productId, action: "AVAILABILITY_UPDATED",
        detail: JSON.stringify({ reason: mutation.context?.reason ?? null,
          before:previousConfig?{policy:previousConfig.policy,seasons:previousConfig.seasons,dateOverrides:previousConfig.dateOverrides,departureRules:previousConfig.departureRules,departureExceptions:previousConfig.departureExceptions}:null,
          after:input }),
      } });
    });
    const saved = await this.inspect(productId);
    if (!saved) throw new Error("Availability configuration was not saved.");
    return saved;
  }

  async setSuspended(productId: string, isSuspended: boolean, reason: string, actorId: string): Promise<AvailabilityConfig> {
    await database.$transaction(async (transaction) => {
      // Capacity holds and stop-sell take this lock before checking the schedule.
      await transaction.product.update({
        where: { id: productId }, data: { updatedAt: new Date() }, select: { id: true },
      });
      const updated = await transaction.productAvailabilityPolicy.updateMany({
        where: { productId, isSuspended: !isSuspended },
        data: { isSuspended },
      });
      if (updated.count !== 1) {
        throw new AvailabilityConflictError("Service suspension changed; refresh and try again.");
      }
      await transaction.productAvailabilitySuspensionEvent.create({
        data: { productId, isSuspended, reason, actorId },
      });
    }, { isolationLevel: "Serializable" });
    const saved = await this.inspect(productId);
    if (!saved) throw new Error("Availability suspension was not saved.");
    return saved;
  }

  async suspensionHistory(productId: string) {
    return database.productAvailabilitySuspensionEvent.findMany({
      where: { productId },
      select: { id: true, isSuspended: true, reason: true, actorId: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async stopSellHistory(productId: string): Promise<readonly StopSellEvent[]> {
    const rows = await database.productStopSellEvent.findMany({
      where: { productId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return rows.map(mapStopSell);
  }

  async activeStopSells(productId: string, serviceDate: string): Promise<readonly StopSellEvent[]> {
    const platformStop = await this.reads.platformDateStopSell.findUnique({
      where: { serviceDate: asDate(serviceDate) },
    });

    const rows = await this.reads.productStopSellEvent.findMany({
      where: { productId, serviceDate: asDate(serviceDate) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const seen = new Set<string>();
    const productStops = rows.flatMap((row) => {
      const scope = row.localTime ?? "";
      if (seen.has(scope)) return [];
      seen.add(scope);
      return row.isStopped ? [mapStopSell(row)] : [];
    });

    if (platformStop && !productStops.some((item) => item.localTime === null)) {
      return [{
        id: platformStop.id,
        productId,
        serviceDate: dateOnly(platformStop.serviceDate),
        localTime: null,
        isStopped: true,
        reason: platformStop.reason,
        actorId: platformStop.actorId,
        createdAt: platformStop.createdAt,
      }, ...productStops];
    }

    return productStops;
  }

  async recordStopSell(productId: string, serviceDate: string, localTime: string | null, isStopped: boolean, reason: string, actorId: string): Promise<StopSellEvent> {
    const row = await database.$transaction(async (transaction) => {
      // A product row lock orders events for every date/departure scope on this product.
      const product = await transaction.product.update({
        where: { id: productId }, data: { updatedAt: new Date() },
        select: { status: true },
      });
      // Archived products can change stop-sell
      const previous = await transaction.productStopSellEvent.findFirst({
        where: { productId, serviceDate: asDate(serviceDate), localTime },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      if ((previous?.isStopped ?? false) === isStopped) {
        throw new AvailabilityConflictError("Stop-sell is already in the requested state for this date or tour time slot.");
      }
      const now = new Date();
      const createdAt = previous && previous.createdAt >= now
        ? new Date(previous.createdAt.getTime() + 1) : now;
      return transaction.productStopSellEvent.create({
        data: { productId, serviceDate: asDate(serviceDate), localTime, isStopped, reason, actorId, createdAt },
      });
    });
    return mapStopSell(row);
  }
}
