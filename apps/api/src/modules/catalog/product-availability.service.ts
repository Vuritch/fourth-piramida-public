import type { ProductStatus } from "./product-catalog.repository.js";
import type { MutationContext } from "../../mutation-context.js";

export type ServiceMode = "DATE_ONLY" | "SCHEDULED";
export type CapacityMode = "UNLIMITED" | "GUESTS" | "VEHICLES" | "GROUPS" | "RESOURCE";
export type OverrideState = "OPEN" | "BLOCKED" | "ON_REQUEST" | "CANCELLED";

export type AvailabilityPolicyInput = Readonly<{
  serviceMode: ServiceMode;
  timeZone: string;
  localStartTime: string;
  minLeadMinutes: number;
  maxAdvanceDays: number | null;
  onRequestDefault: boolean;
  isSuspended: boolean;
  capacityMode: CapacityMode;
  defaultCapacity: number | null;
  fewLeftThreshold: number;
}>;

export type SeasonInput = Readonly<{
  startDate: string;
  endDate: string | null;
  weekdays: readonly number[];
  isActive: boolean;
}>;

export type DateOverrideInput = Readonly<{
  serviceDate: string;
  state: OverrideState;
  capacityLimit: number | null;
  reason: string | null;
}>;

export type DepartureRuleInput = Readonly<{
  startDate: string;
  endDate: string | null;
  weekdays: readonly number[];
  localTime: string;
  capacityLimit: number | null;
  onRequest: boolean;
  isActive: boolean;
}>;

export type DepartureExceptionInput = Readonly<{
  serviceDate: string;
  localTime: string;
  state: "OPEN" | "ON_REQUEST" | "CLOSED" | "CANCELLED";
  capacityLimit: number | null;
  reason: string | null;
}>;

export type AvailabilityConfigInput = Readonly<{
  policy: AvailabilityPolicyInput;
  seasons: readonly SeasonInput[];
  dateOverrides: readonly DateOverrideInput[];
  departureRules: readonly DepartureRuleInput[];
  departureExceptions: readonly DepartureExceptionInput[];
}>;

export type AvailabilityConfig = AvailabilityConfigInput & Readonly<{
  productId: string;
  productStatus: ProductStatus;
  bookingCutoffMinutes: number | null;
  updatedAt?: string;
}>;

export type AvailabilityMutation = Readonly<{
  expectedUpdatedAt?: string | null;
  context?: MutationContext;
}>;

export type ScheduleWindow = Readonly<{
  serviceDate: string;
  state: "OPEN" | "ON_REQUEST" | "CLOSED";
  reasons: readonly string[];
  capacityMode: CapacityMode;
  departures: readonly Readonly<{
    localTime: string;
    startsAt: string;
    state: "OPEN" | "ON_REQUEST";
    capacityLimit: number | null;
  }>[];
  capacityLimit: number | null;
  dailyCapacityLimit?: number | null;
  unavailableLocalTimes?: readonly string[];
}>;

export type StopSellEvent = Readonly<{
  id: string;
  productId: string;
  serviceDate: string;
  localTime: string | null;
  isStopped: boolean;
  reason: string;
  actorId: string;
  createdAt: Date;
}>;

export interface ProductAvailabilityRepository {
  product(productId: string): Promise<Readonly<{ status: ProductStatus; bookingCutoffMinutes: number | null }> | null>;
  inspect(productId: string): Promise<AvailabilityConfig | null>;
  replace(productId: string, input: AvailabilityConfigInput, mutation?: AvailabilityMutation): Promise<AvailabilityConfig>;
  setSuspended(productId: string, isSuspended: boolean, reason: string, actorId: string): Promise<AvailabilityConfig>;
  suspensionHistory(productId: string): Promise<readonly Readonly<{
    id: string; isSuspended: boolean; reason: string; actorId: string; createdAt: Date;
  }>[]>;
  stopSellHistory(productId: string): Promise<readonly StopSellEvent[]>;
  activeStopSells(productId: string, serviceDate: string): Promise<readonly StopSellEvent[]>;
  recordStopSell(productId: string, serviceDate: string, localTime: string | null, isStopped: boolean, reason: string, actorId: string): Promise<StopSellEvent>;
}

export class AvailabilityNotFoundError extends Error {
  constructor() {
    super("The requested product or availability configuration was not found.");
    this.name = "AvailabilityNotFoundError";
  }
}

export class AvailabilityConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AvailabilityConflictError";
  }
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validWeekdays(days: readonly number[]): boolean {
  return days.length > 0 && new Set(days).size === days.length &&
    days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6);
}

function validTime(value: string): boolean {
  return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
}

export function validateAvailabilityConfig(input: AvailabilityConfigInput): void {
  const { policy } = input;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: policy.timeZone }).format(new Date());
  } catch {
    throw new AvailabilityConflictError("Use a valid IANA time zone.");
  }
  if (!validTime(policy.localStartTime) || policy.minLeadMinutes < 0 ||
    !Number.isInteger(policy.minLeadMinutes) ||
    (policy.maxAdvanceDays !== null && (!Number.isInteger(policy.maxAdvanceDays) || policy.maxAdvanceDays < 1)) ||
    !Number.isInteger(policy.fewLeftThreshold) || policy.fewLeftThreshold < 1) {
    throw new AvailabilityConflictError("Availability cutoff, start time, or advance window is invalid.");
  }
  if (policy.capacityMode !== "UNLIMITED" || policy.defaultCapacity !== null) {
    throw new AvailabilityConflictError("Product capacity mode must be UNLIMITED with null defaultCapacity. Numeric limits can only be set on specific dates or tour time slots.");
  }
  for (const season of input.seasons) {
    if (!validDate(season.startDate) || (season.endDate !== null && (!validDate(season.endDate) || season.endDate < season.startDate)) ||
      !validWeekdays(season.weekdays)) {
      throw new AvailabilityConflictError("Operating seasons need valid dates and weekdays.");
    }
  }
  for (let index = 0; index < input.seasons.length; index++) {
    const first = input.seasons[index];
    if (!first?.isActive) continue;
    for (const second of input.seasons.slice(index + 1)) {
      if (!second.isActive) continue;
      const firstEnd = first.endDate ?? "9999-12-31";
      const secondEnd = second.endDate ?? "9999-12-31";
      if (first.startDate <= secondEnd && second.startDate <= firstEnd &&
        first.weekdays.some((day) => second.weekdays.includes(day))) {
        throw new AvailabilityConflictError("Active operating seasons cannot overlap on the same weekdays.");
      }
    }
  }
  for (const override of input.dateOverrides) {
    if (!validDate(override.serviceDate) ||
      (override.capacityLimit !== null && (!Number.isInteger(override.capacityLimit) || override.capacityLimit < 1))) {
      throw new AvailabilityConflictError("Date overrides need a valid date and positive capacity limit.");
    }
  }
  if (new Set(input.dateOverrides.map((item) => item.serviceDate)).size !== input.dateOverrides.length) {
    throw new AvailabilityConflictError("Only one override can be defined per service date.");
  }
  for (const rule of input.departureRules) {
    if (!validDate(rule.startDate) || (rule.endDate !== null && (!validDate(rule.endDate) || rule.endDate < rule.startDate)) ||
      !validWeekdays(rule.weekdays) || !validTime(rule.localTime) ||
      (rule.capacityLimit !== null && (!Number.isInteger(rule.capacityLimit) || rule.capacityLimit < 1))) {
      throw new AvailabilityConflictError("Tour Time Slot rules need valid dates, weekdays, time, and capacity.");
    }
  }
  if (policy.serviceMode === "DATE_ONLY" && input.departureRules.length > 0) {
    throw new AvailabilityConflictError("Date-only products cannot have tour time slot rules.");
  }
  if (policy.serviceMode === "DATE_ONLY" && input.departureExceptions.length > 0) {
    throw new AvailabilityConflictError("Date-only products cannot have tour time slot exceptions.");
  }
  for (const exception of input.departureExceptions) {
    if (!validDate(exception.serviceDate) || !validTime(exception.localTime) ||
      (exception.capacityLimit !== null && (!Number.isInteger(exception.capacityLimit) || exception.capacityLimit < 1)) ||
      ((exception.state === "CLOSED" || exception.state === "CANCELLED") && exception.capacityLimit !== null)) {
      throw new AvailabilityConflictError("Tour Time Slot exceptions need a valid date, time, state, and capacity.");
    }
  }
  if (new Set(input.departureExceptions.map((item) => `${item.serviceDate}|${item.localTime}`)).size !== input.departureExceptions.length) {
    throw new AvailabilityConflictError("Only one exception can be defined per tour time slot and date.");
  }
  for (let index = 0; index < input.departureRules.length; index++) {
    const first = input.departureRules[index];
    if (!first?.isActive) continue;
    for (const second of input.departureRules.slice(index + 1)) {
      if (second.isActive && first.localTime === second.localTime &&
        first.startDate <= (second.endDate ?? "9999-12-31") && second.startDate <= (first.endDate ?? "9999-12-31") &&
        first.weekdays.some((day) => second.weekdays.includes(day))) {
        throw new AvailabilityConflictError("Active tour time slot rules at the same time cannot overlap.");
      }
    }
  }
}

function localParts(date: Date, timeZone: string): Readonly<{
  year: number; month: number; day: number; hour: number; minute: number;
}> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (key: string) => Number(parts.find((part) => part.type === key)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

export class NonexistentTourTimeSlotError extends AvailabilityConflictError {
  constructor() { super("This Tour Time Slot does not exist on this date because the clocks change. Choose another time or date."); this.name = "NonexistentTourTimeSlotError"; }
}

export function localDateTimeToUtc(serviceDate: string, localTime: string, timeZone: string): Date {
  if (!validDate(serviceDate) || !validTime(localTime)) throw new Error("Invalid local service date or time.");
  const [year = 0, month = 0, day = 0] = serviceDate.split("-").map(Number);
  const [hour = 0, minute = 0] = localTime.split(":").map(Number);
  const expected = Date.UTC(year, month - 1, day, hour, minute);
  let guess = expected;
  for (let attempt = 0; attempt < 4; attempt++) {
    const actual = localParts(new Date(guess), timeZone);
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const difference = expected - actualAsUtc;
    if (difference === 0) return new Date(guess);
    guess += difference;
  }
  throw new NonexistentTourTimeSlotError();
}

function daysBetween(first: string, second: string): number {
  return Math.round((Date.parse(`${second}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86400000);
}

export function evaluateScheduleWindow(config: AvailabilityConfig, serviceDate: string, now: Date, activeStopSells: readonly Pick<StopSellEvent, "localTime">[] = []): ScheduleWindow {
  if (!validDate(serviceDate)) throw new Error("Service date must use YYYY-MM-DD.");
  const { policy } = config;
  const local = localParts(now, policy.timeZone);
  const bookingLocalDate = `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`;
  const reasons: string[] = [];
  if (policy.isSuspended) reasons.push("SUSPENDED");
  if (activeStopSells.some((item) => item.localTime === null)) reasons.push("STOP_SELL");
  if (policy.maxAdvanceDays !== null && daysBetween(bookingLocalDate, serviceDate) > policy.maxAdvanceDays) {
    reasons.push("TOO_FAR_AHEAD");
  }
  const weekday = new Date(`${serviceDate}T00:00:00Z`).getUTCDay();
  const override = config.dateOverrides.find((item) => item.serviceDate === serviceDate);
  const seasonal = config.seasons.some((season) => season.isActive &&
    serviceDate >= season.startDate && (season.endDate === null || serviceDate <= season.endDate) && season.weekdays.includes(weekday));
  if (override?.state === "BLOCKED") reasons.push("BLOCKED_DATE");
  if (override?.state === "CANCELLED") reasons.push("CANCELLED_DEPARTURE");
  else if (!seasonal && override?.state !== "OPEN" && override?.state !== "ON_REQUEST" &&
    !config.departureExceptions.some((item) => item.serviceDate === serviceDate && item.state !== "CLOSED" && item.state !== "CANCELLED")) {
    reasons.push("OUTSIDE_OPERATING_SEASON");
  }

  const cutoffMinutes = Math.max(policy.minLeadMinutes, config.bookingCutoffMinutes ?? 0);
  const capacityLimit = override?.capacityLimit ?? policy.defaultCapacity;
  if (policy.serviceMode === "DATE_ONLY") {
    try {
      const startsAt = localDateTimeToUtc(serviceDate, policy.localStartTime, policy.timeZone);
      if (now.getTime() > startsAt.getTime() - cutoffMinutes * 60000) reasons.push("BOOKING_CUTOFF");
    } catch (error) {
      if (!(error instanceof NonexistentTourTimeSlotError)) throw error;
      reasons.push("NONEXISTENT_LOCAL_TIME");
    }
    return {
      serviceDate,
      state: reasons.length ? "CLOSED" : override?.state === "ON_REQUEST" || policy.onRequestDefault ? "ON_REQUEST" : "OPEN",
      reasons,
      capacityMode: policy.capacityMode,
      departures: [],
      capacityLimit,
      dailyCapacityLimit: capacityLimit,
    };
  }

  const rules = config.departureRules.filter((rule) => rule.isActive &&
    serviceDate >= rule.startDate && (rule.endDate === null || serviceDate <= rule.endDate) && rule.weekdays.includes(weekday));
  const departuresByTime = new Map<string, ScheduleWindow["departures"][number]>();
  const unavailableLocalTimes: string[] = [];
  const slotInstant = (time: string) => {
    try { return localDateTimeToUtc(serviceDate, time, policy.timeZone); }
    catch (error) { if (!(error instanceof NonexistentTourTimeSlotError)) throw error; unavailableLocalTimes.push(time); return null; }
  };
  for (const rule of rules) {
    const startsAt = slotInstant(rule.localTime);
    if (!startsAt) continue;
    departuresByTime.set(rule.localTime, {
      localTime: rule.localTime,
      startsAt: startsAt.toISOString(),
      state: override?.state === "ON_REQUEST" || rule.onRequest || policy.onRequestDefault ? "ON_REQUEST" : "OPEN",
      capacityLimit: rule.capacityLimit ?? capacityLimit,
    });
  }
  for (const exception of config.departureExceptions.filter((item) => item.serviceDate === serviceDate)) {
    if (exception.state === "CLOSED" || exception.state === "CANCELLED") {
      departuresByTime.delete(exception.localTime);
      continue;
    }
    const startsAt = slotInstant(exception.localTime);
    if (!startsAt) continue;
    departuresByTime.set(exception.localTime, {
      localTime: exception.localTime,
      startsAt: startsAt.toISOString(),
      state: exception.state === "ON_REQUEST" ? "ON_REQUEST" : "OPEN",
      // A dated departure is an explicit override. Null means unlimited,
      // rather than inheriting a recurring departure's numeric limit.
      capacityLimit: exception.capacityLimit,
    });
  }
  const departures = [...departuresByTime.values()].filter((item) =>
    !activeStopSells.some((stop) => stop.localTime === item.localTime) &&
    now.getTime() <= Date.parse(item.startsAt) - cutoffMinutes * 60000);
  if (departures.length === 0) reasons.push("NO_OPEN_DEPARTURE");
  if (!departures.length && unavailableLocalTimes.length) reasons.push("NONEXISTENT_LOCAL_TIME");
  return {
    serviceDate,
    state: reasons.length ? "CLOSED" : departures.every((item) => item.state === "ON_REQUEST") ? "ON_REQUEST" : "OPEN",
    reasons,
    capacityMode: policy.capacityMode,
    departures: reasons.length ? [] : departures.sort((a, b) => a.localTime.localeCompare(b.localTime)),
    capacityLimit,
    dailyCapacityLimit: override?.capacityLimit ?? null,
    ...(unavailableLocalTimes.length ? { unavailableLocalTimes: [...new Set(unavailableLocalTimes)] } : {}),
  };
}

export class ProductAvailabilityService {
  constructor(private readonly repository: ProductAvailabilityRepository) {}

  async get(productId: string): Promise<AvailabilityConfig | null> {
    const product = await this.repository.product(productId);
    if (!product) throw new AvailabilityNotFoundError();
    return this.repository.inspect(productId);
  }

  async replace(productId: string, input: AvailabilityConfigInput, mutation: AvailabilityMutation = {}): Promise<AvailabilityConfig> {
    const product = await this.repository.product(productId);
    if (!product) throw new AvailabilityNotFoundError();
    if (product.status === "PUBLISHED" &&
      (!mutation.expectedUpdatedAt || !mutation.context?.actorId || (mutation.context.reason?.length ?? 0) < 5)) {
      throw new AvailabilityConflictError("Live availability changes require the current configuration version and a recorded reason.");
    }
    validateAvailabilityConfig(input);
    const current = await this.repository.inspect(productId);
    if (input.policy.isSuspended !== (current?.policy.isSuspended ?? false)) {
      throw new AvailabilityConflictError("Use the suspension action to pause or resume service with a reason.");
    }
    return this.repository.replace(productId, input, mutation);
  }

  async setSuspended(productId: string, isSuspended: boolean, reason: string, actorId: string) {
    const product = await this.repository.product(productId);
    if (!product) throw new AvailabilityNotFoundError();
    const current = await this.repository.inspect(productId);
    if (!current) throw new AvailabilityNotFoundError();
    if (current.policy.isSuspended === isSuspended) {
      throw new AvailabilityConflictError("Service suspension is already in the requested state.");
    }
    if (reason.trim().length < 5 || reason.trim().length > 500) {
      throw new AvailabilityConflictError("A reason between 5 and 500 characters is required.");
    }
    return this.repository.setSuspended(productId, isSuspended, reason.trim(), actorId);
  }

  async suspensionHistory(productId: string) {
    if (!await this.repository.product(productId)) throw new AvailabilityNotFoundError();
    return this.repository.suspensionHistory(productId);
  }

  async preview(productId: string, serviceDate: string, now = new Date(), confirmedAmendment = false): Promise<ScheduleWindow> {
    const config = await this.get(productId);
    if (!config) throw new AvailabilityNotFoundError();
    const stops = await this.repository.activeStopSells(productId, serviceDate);
    return evaluateScheduleWindow(confirmedAmendment ? { ...config, bookingCutoffMinutes: 0,
      policy: { ...config.policy, minLeadMinutes: 0 } } : config, serviceDate, now, stops);
  }

  async stopSellHistory(productId: string): Promise<readonly StopSellEvent[]> {
    if (!await this.repository.product(productId)) throw new AvailabilityNotFoundError();
    return this.repository.stopSellHistory(productId);
  }

  async changeStopSell(productId: string, serviceDate: string, localTime: string | null, isStopped: boolean, reason: string | undefined, actorId: string): Promise<StopSellEvent> {
    const config = await this.get(productId);
    if (!config) throw new AvailabilityNotFoundError();
    const effectiveReason = reason?.trim() || (isStopped ? "Stop-sell activated" : "Stop-sell removed");
    if (!validDate(serviceDate) || (localTime !== null && !validTime(localTime)) || effectiveReason.length > 500) {
      throw new AvailabilityConflictError("Use a valid date, optional tour time slot, and a reason under 500 characters.");
    }
    if (config.policy.serviceMode === "DATE_ONLY" && localTime !== null) {
      throw new AvailabilityConflictError("Date-only products cannot have a tour time slot stop-sell.");
    }
    if (config.policy.serviceMode === "SCHEDULED" && localTime !== null) {
      const weekday = new Date(`${serviceDate}T00:00:00Z`).getUTCDay();
      const exception = config.departureExceptions.find((item) => item.serviceDate === serviceDate && item.localTime === localTime);
      const exists = exception ? exception.state !== "CLOSED" : config.departureRules.some((rule) => rule.isActive &&
        rule.localTime === localTime && serviceDate >= rule.startDate &&
        (rule.endDate === null || serviceDate <= rule.endDate) && rule.weekdays.includes(weekday));
      if (!exists) throw new AvailabilityConflictError("This tour time slot is not defined for the service date.");
    }
    return this.repository.recordStopSell(productId, serviceDate, localTime, isStopped, effectiveReason, actorId);
  }
}
