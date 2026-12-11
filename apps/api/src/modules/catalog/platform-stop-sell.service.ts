import { database } from "../../database.js";

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function asDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export type PlatformStopSellItem = Readonly<{
  id: string;
  serviceDate: string;
  reason: string;
  actorId: string;
  actorName?: string | null;
  createdAt: Date;
}>;

export class PlatformStopSellError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlatformStopSellError";
  }
}

export class PlatformStopSellService {
  async list(): Promise<readonly PlatformStopSellItem[]> {
    const rows = await database.platformDateStopSell.findMany({
      orderBy: { serviceDate: "desc" },
      include: { actor: { select: { name: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      serviceDate: dateOnly(row.serviceDate),
      reason: row.reason,
      actorId: row.actorId,
      actorName: row.actor.name,
      createdAt: row.createdAt,
    }));
  }

  async create(serviceDate: string, reason: string, actorId: string): Promise<PlatformStopSellItem> {
    if (!validDate(serviceDate)) {
      throw new PlatformStopSellError("A valid service date (YYYY-MM-DD) is required.");
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      throw new PlatformStopSellError("A reason between 5 and 500 characters is required.");
    }

    return database.$transaction(async (tx) => {
      const existing = await tx.platformDateStopSell.findUnique({
        where: { serviceDate: asDate(serviceDate) },
      });
      if (existing) {
        throw new PlatformStopSellError("A platform-wide stop-sell is already active for this date.");
      }

      const created = await tx.platformDateStopSell.create({
        data: {
          serviceDate: asDate(serviceDate),
          reason: cleanReason,
          actorId,
        },
        include: { actor: { select: { name: true } } },
      });

      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          category: "CATALOG",
          entityType: "PLATFORM",
          entityId: created.id,
          action: "PLATFORM_DATE_STOP_SELL_ACTIVATED",
          detail: JSON.stringify({
            serviceDate,
            reason: cleanReason,
          }),
        },
      });

      return {
        id: created.id,
        serviceDate: dateOnly(created.serviceDate),
        reason: created.reason,
        actorId: created.actorId,
        actorName: created.actor.name,
        createdAt: created.createdAt,
      };
    });
  }

  async remove(serviceDate: string, actorId: string): Promise<void> {
    if (!validDate(serviceDate)) {
      throw new PlatformStopSellError("A valid service date (YYYY-MM-DD) is required.");
    }

    await database.$transaction(async (tx) => {
      const existing = await tx.platformDateStopSell.findUnique({
        where: { serviceDate: asDate(serviceDate) },
      });
      if (!existing) {
        throw new PlatformStopSellError("No active platform-wide stop-sell found for this date.");
      }

      await tx.platformDateStopSell.delete({
        where: { serviceDate: asDate(serviceDate) },
      });

      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          category: "CATALOG",
          entityType: "PLATFORM",
          entityId: existing.id,
          action: "PLATFORM_DATE_STOP_SELL_CLEARED",
          detail: JSON.stringify({
            serviceDate,
            previousReason: existing.reason,
          }),
        },
      });
    });
  }
}
