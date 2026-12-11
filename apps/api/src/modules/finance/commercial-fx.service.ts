export type SettlementCurrencyRecord = Readonly<{
  code: string;
  displayName: string;
  isEnabled: boolean;
  currentRate: FxRateVersion | null;
}>;

export type FxRateVersion = Readonly<{
  id: string;
  currencyCode: string;
  unitsPerUsd: string;
  referenceRate: string | null;
  referenceSource: string | null;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdByUserId: string;
}>;

export type FxRateSnapshot = Readonly<{
  rateVersionId: string | null;
  baseCurrencyCode: "USD";
  settlementCurrencyCode: string;
  unitsPerUsd: string;
  effectiveFrom: Date | null;
}>;

export interface CommercialFxRepository {
  listCurrencies(): Promise<readonly SettlementCurrencyRecord[]>;
  findCurrency(code: string): Promise<SettlementCurrencyRecord | null>;
  rateAt(code: string, at: Date): Promise<FxRateVersion | null>;
  history(code: string): Promise<readonly FxRateVersion[]>;
  setRate(code: string, unitsPerUsd: string, referenceRate: string | null, referenceSource: string | null, actorId: string, confirmation?: { expectedRateId: string | null; reason: string }): Promise<FxRateVersion>;
  setEnabled(code: string, isEnabled: boolean): Promise<SettlementCurrencyRecord>;
}

export interface ExchangeRateProvider {
  resolve(settlementCurrencyCode: string, at: Date): Promise<FxRateSnapshot>;
}

export class FxCurrencyNotFoundError extends Error {
  constructor() {
    super("The settlement currency was not found.");
    this.name = "FxCurrencyNotFoundError";
  }
}

export class FxConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FxConfigurationError";
  }
}

export function parseRateScaled(value: string): bigint {
  if (!/^\d{1,10}(\.\d{1,8})?$/.test(value)) {
    throw new FxConfigurationError("Use a positive rate with at most eight decimals.");
  }
  const [whole = "0", fraction = ""] = value.split(".");
  const scaled = BigInt(whole) * 100000000n + BigInt(fraction.padEnd(8, "0"));
  if (scaled <= 0n) throw new FxConfigurationError("Exchange rates must be greater than zero.");
  return scaled;
}

export function convertUsdCents(usdCents: number, unitsPerUsd: string): number {
  if (!Number.isSafeInteger(usdCents) || usdCents < 0) {
    throw new FxConfigurationError("USD amount must be nonnegative integer cents.");
  }
  const rate = parseRateScaled(unitsPerUsd);
  const converted = (BigInt(usdCents) * rate + 50000000n) / 100000000n;
  if (converted > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new FxConfigurationError("Converted amount is too large.");
  }
  return Number(converted);
}

export class PersistedCommercialRateProvider implements ExchangeRateProvider {
  constructor(private readonly repository: CommercialFxRepository) {}

  async resolve(settlementCurrencyCode: string, at: Date): Promise<FxRateSnapshot> {
    const code = settlementCurrencyCode.trim().toUpperCase();
    const currency = await this.repository.findCurrency(code);
    if (!currency) throw new FxCurrencyNotFoundError();
    if (!currency.isEnabled) throw new FxConfigurationError(`${code} is not enabled for settlement.`);
    if (code === "USD") {
      return {
        rateVersionId: null, baseCurrencyCode: "USD", settlementCurrencyCode: "USD",
        unitsPerUsd: "1.00000000", effectiveFrom: null,
      };
    }
    const rate = await this.repository.rateAt(code, at);
    if (!rate) throw new FxConfigurationError(`No commercial ${code} rate is effective at the requested time.`);
    return {
      rateVersionId: rate.id,
      baseCurrencyCode: "USD",
      settlementCurrencyCode: code,
      unitsPerUsd: rate.unitsPerUsd,
      effectiveFrom: rate.effectiveFrom,
    };
  }
}

export class CommercialFxService {
  constructor(private readonly repository: CommercialFxRepository) {}

  async listCurrencies() {
    return this.repository.listCurrencies();
  }

  async history(code: string) {
    const normalized = code.trim().toUpperCase();
    if (!await this.repository.findCurrency(normalized)) throw new FxCurrencyNotFoundError();
    return this.repository.history(normalized);
  }

  async setRate(code: string, unitsPerUsd: string, referenceRate: string | null, referenceSource: string | null, actorId: string, confirmation?: { expectedRateId: string | null; reason: string }) {
    const normalized = code.trim().toUpperCase();
    const currency = await this.repository.findCurrency(normalized);
    if (!currency) throw new FxCurrencyNotFoundError();
    if (normalized === "USD") throw new FxConfigurationError("USD is the base currency and always has rate 1.");
    parseRateScaled(unitsPerUsd);
    if (referenceRate !== null) parseRateScaled(referenceRate);
    if ((referenceRate !== null) !== Boolean(referenceSource?.trim())) {
      throw new FxConfigurationError("A reference rate and its source must be supplied together.");
    }
    return this.repository.setRate(normalized, unitsPerUsd, referenceRate, referenceSource?.trim() ?? null, actorId, confirmation);
  }

  async setEnabled(code: string, isEnabled: boolean) {
    const normalized = code.trim().toUpperCase();
    const currency = await this.repository.findCurrency(normalized);
    if (!currency) throw new FxCurrencyNotFoundError();
    if (normalized === "USD" && !isEnabled) {
      throw new FxConfigurationError("USD is the base commercial currency and cannot be disabled.");
    }
    if (isEnabled && normalized !== "USD" && !currency.currentRate) {
      throw new FxConfigurationError("Set a commercial rate before enabling this settlement currency.");
    }
    return this.repository.setEnabled(normalized, isEnabled);
  }
}
