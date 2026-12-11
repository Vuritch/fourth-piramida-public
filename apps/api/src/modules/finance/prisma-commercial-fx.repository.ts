import { database, databaseSchemaSql } from "../../database.js";
import { auditEntityId, recordAudit } from "../audit/audit-recording.js";
import { FxConfigurationError, type CommercialFxRepository, type FxRateVersion, type SettlementCurrencyRecord } from "./commercial-fx.service.js";

type RateRow = Readonly<{
  id: string;
  currencyCode: string;
  unitsPerUsd: { toFixed: (digits: number) => string };
  referenceRate: { toFixed: (digits: number) => string } | null;
  referenceSource: string | null;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdByUserId: string;
}>;

function mapRate(row: RateRow): FxRateVersion {
  return {
    id: row.id,
    currencyCode: row.currencyCode.trim(),
    unitsPerUsd: row.unitsPerUsd.toFixed(8),
    referenceRate: row.referenceRate?.toFixed(8) ?? null,
    referenceSource: row.referenceSource,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    createdByUserId: row.createdByUserId,
  };
}

type CurrencyRow = Readonly<{
  code: string;
  displayName: string;
  isEnabled: boolean;
  rates: readonly RateRow[];
}>;

function mapCurrency(row: CurrencyRow): SettlementCurrencyRecord {
  return {
    code: row.code.trim(),
    displayName: row.displayName,
    isEnabled: row.isEnabled,
    currentRate: row.rates[0] ? mapRate(row.rates[0]) : null,
  };
}

const withCurrentRate = {
  rates: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" as const }, take: 1 },
};

export class PrismaCommercialFxRepository implements CommercialFxRepository {
  async listCurrencies(): Promise<readonly SettlementCurrencyRecord[]> {
    const rows = await database.settlementCurrency.findMany({
      include: withCurrentRate,
      orderBy: { code: "asc" },
    });
    return rows.map(mapCurrency);
  }

  async findCurrency(code: string): Promise<SettlementCurrencyRecord | null> {
    const row = await database.settlementCurrency.findUnique({
      where: { code }, include: withCurrentRate,
    });
    return row ? mapCurrency(row) : null;
  }

  async rateAt(code: string, at: Date): Promise<FxRateVersion | null> {
    const row = await database.commercialFxRate.findFirst({
      where: {
        currencyCode: code,
        effectiveFrom: { lte: at },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
      },
      orderBy: { effectiveFrom: "desc" },
    });
    return row ? mapRate(row) : null;
  }

  async history(code: string): Promise<readonly FxRateVersion[]> {
    const rows = await database.commercialFxRate.findMany({
      where: { currencyCode: code }, orderBy: { effectiveFrom: "desc" },
    });
    return rows.map(mapRate);
  }

  async setRate(code: string, unitsPerUsd: string, referenceRate: string | null, referenceSource: string | null, actorId: string, confirmation?: {expectedRateId:string|null;reason:string}): Promise<FxRateVersion> {
    const row = await database.$transaction(async (transaction) => {
      // The currency row serializes competing rate changes before either closes a version.
      await transaction.settlementCurrency.update({
        where: { code }, data: { updatedAt: new Date() },
      });
      const current = await transaction.commercialFxRate.findFirst({
        where: { currencyCode: code, effectiveTo: null },
        orderBy: { effectiveFrom: "desc" },
      });
      if (confirmation && (current?.id ?? null) !== confirmation.expectedRateId) throw new FxConfigurationError("The general FX rate changed. Reload and confirm the new rate again.");
      const now = new Date();
      const effectiveFrom = current && current.effectiveFrom >= now
        ? new Date(current.effectiveFrom.getTime() + 1) : now;
      if (current) {
        await transaction.commercialFxRate.update({
          where: { id: current.id }, data: { effectiveTo: effectiveFrom },
        });
      }
      const created = await transaction.commercialFxRate.create({
        data: {
          currencyCode: code, unitsPerUsd, referenceRate, referenceSource,
          effectiveFrom, createdByUserId: actorId,
        },
      });
      await transaction.administrativeAuditEvent.create({data:{actorId,category:"FINANCE",entityType:"COMMERCIAL_FX_RATE",entityId:created.id,action:"GENERAL_FX_RATE_CONFIRMED",detail:JSON.stringify({currencyCode:code,before:current?.unitsPerUsd.toFixed(8)??null,after:unitsPerUsd,reason:confirmation?.reason??"General FX configuration",previousRateId:current?.id??null})}});
      return created;
    });
    return mapRate(row);
  }

  async setEnabled(code: string, isEnabled: boolean): Promise<SettlementCurrencyRecord> {
    const row = await database.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe(`SELECT code FROM ${databaseSchemaSql}.settlement_currencies WHERE code=$1 FOR UPDATE`,code);
      const before=await transaction.settlementCurrency.findUnique({where:{code}});
      const currency = await transaction.settlementCurrency.update({
        where: { code }, data: { isEnabled }, include: withCurrentRate,
      });
      if (isEnabled && code !== "USD") {
        const now = new Date();
        const effective = await transaction.commercialFxRate.findFirst({
          where: {
            currencyCode: code, effectiveFrom: { lte: now },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
          },
        });
        if (!effective) throw new FxConfigurationError(`No commercial ${code} rate is effective now.`);
      }
      await recordAudit(transaction,{category:'SETTINGS',entityType:'CURRENCY',entityId:auditEntityId('currency:'+code),action:'CURRENCY_SETTINGS_UPDATED',before:before?{code,isEnabled:before.isEnabled}:null,after:{code,isEnabled:currency.isEnabled}});
      return currency;
    });
    return mapCurrency(row);
  }
}
