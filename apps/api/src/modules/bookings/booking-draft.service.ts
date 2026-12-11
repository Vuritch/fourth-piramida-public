import type { BookingListFilter } from "./booking-list-filter.js";
import { selectedOptionPassengerQuantitiesSchema, type PassengerQuantities } from "./booking-extra-services.js";
import { preserveHiddenIdentities, validatePassengers, type BookingPassenger, type PassengerFieldPolicy } from "./booking-passengers.js";
import { checkAndApplyScheduledCurrency } from "../partners/partner-currency-request.service.js";

export type BookingDraftInput = Readonly<{
  productId: string | null;
  serviceDate: string | null;
  departureLocalTime: string | null;
  guestLanguageCode?: string | undefined;
  adultCount: number;
  childCount: number;
  infantCount: number;
  passengers?: readonly BookingPassenger[] | undefined;
  leadGuestName: string | null;
  leadGuestPhone: string | null;
  leadGuestEmail: string | null;
  partnerReference: string | null;
  notes: string | null;
  tagIds?: readonly string[] | undefined;
  customTags?: readonly string[] | undefined;
  customerCollectionMode?: "PARTNER" | "FOURTH_PIRAMIDA" | undefined;
  customerCurrencyCode: string | null;
  customerSellingAmount: string | null;
  declaredPartnerCollectionAmount: string | null;
  expectedFpCollectionAmount: string | null;
  settlementCurrencyCode: string | null;
  pickupHotelName?: string | null | undefined;
  roomNumber: string | null;
  requestedCapacityUnits: number | null;
  selectedOptionChoiceIds: readonly string[];
  selectedOptionQuantities?: Readonly<Record<string, number>> | undefined;
  selectedOptionPassengerQuantities?: PassengerQuantities | null | undefined;
  promotionCode: string | null;
}>;

export type BookingDraftRecord = BookingDraftInput & Readonly<{
  businessRulesVersion?: number;
  passengers: readonly BookingPassenger[];
  id: string;
  partnerCompanyId: string;
  officialReference: string | null;
  approvalStatus: "DRAFT" | "CHANGES_REQUESTED";
  version: number;
  createdByUserId: string;
  updatedByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}>;

export interface BookingDraftRepository {
  partnerIsActive(partnerCompanyId: string): Promise<boolean>;
  productIsPublished(productId: string): Promise<boolean>;
  productIsAccessible(productId: string, partnerCompanyId: string, serviceDate: string | null): Promise<boolean>;
  settlementCurrencyIsEnabled(code: string): Promise<boolean>;
  passengerFieldPolicy(productId: string): Promise<PassengerFieldPolicy | null>;
  activeDocumentOrdinals(bookingId: string): Promise<readonly (number | null)[]>;
  list(scopePartnerCompanyId: string | null, offset?: number, limit?: number,
    cursor?: string, filter?: BookingListFilter): Promise<readonly BookingDraftRecord[]>;
  count(scopePartnerCompanyId: string | null, filter?: BookingListFilter): Promise<number>;
  findById(id: string, scopePartnerCompanyId: string | null): Promise<BookingDraftRecord | null>;
  create(partnerCompanyId: string, input: BookingDraftInput, actorId: string): Promise<BookingDraftRecord>;
  update(id: string, scopePartnerCompanyId: string | null, expectedVersion: number, input: BookingDraftInput, actorId: string): Promise<BookingDraftRecord | null>;
  delete(id: string, scopePartnerCompanyId: string | null): Promise<boolean>;
}

export class BookingDraftNotFoundError extends Error {
  constructor() { super("The booking draft was not found."); this.name = "BookingDraftNotFoundError"; }
}

export class BookingDraftConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BookingDraftConflictError"; }
}

export function simpleBookingInput(input: BookingDraftInput): BookingDraftInput {
  const passengers = (input.passengers ?? []).filter((item) => item.ageYears !== undefined || item.name?.trim())
    .map(({ ordinal, ageYears, name }) => ({ ordinal, ageYears, name: name?.trim() || null, nationality: null, birthDate: null, identityNumber: null, identityExpiry: null }));
  const mode = input.customerCollectionMode ?? "PARTNER";
  return { ...input, passengers, leadGuestEmail: null, promotionCode: null,
    customerSellingAmount: null, declaredPartnerCollectionAmount: null, settlementCurrencyCode: input.settlementCurrencyCode ?? "USD",
    customerCollectionMode: mode,
    customerCurrencyCode: mode === "FOURTH_PIRAMIDA" ? (input.customerCurrencyCode ?? "USD") : null,
    expectedFpCollectionAmount: mode === "FOURTH_PIRAMIDA" ? input.expectedFpCollectionAmount : null,
    requestedCapacityUnits: 1 };
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateBookingDraft(input: BookingDraftInput): void {
  if (input.serviceDate !== null && !validDate(input.serviceDate)) {
    throw new BookingDraftConflictError("The service date is invalid.");
  }
  if (input.departureLocalTime !== null &&
    (input.serviceDate === null || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(input.departureLocalTime))) {
    throw new BookingDraftConflictError("A tour time slot needs a valid service date and local time.");
  }
  if ([input.adultCount, input.childCount, input.infantCount].some((count) => !Number.isInteger(count) || count < 0 || count > 10000)) {
    throw new BookingDraftConflictError("Passenger counts must be nonnegative whole numbers.");
  }
  if (input.customerSellingAmount !== null &&
    (!/^\d{1,12}(\.\d{1,2})?$/.test(input.customerSellingAmount) || input.customerCurrencyCode === null)) {
    throw new BookingDraftConflictError("A customer selling amount needs a customer currency and a valid nonnegative amount.");
  }
  for (const declared of [input.declaredPartnerCollectionAmount]) {
    if (declared !== null && (!/^\d{1,12}(\.\d{1,2})?$/.test(declared) ||
      input.customerCurrencyCode === null || input.customerSellingAmount === null)) {
      throw new BookingDraftConflictError("Payment declarations need a customer selling price and currency.");
    }
  }
  if (input.expectedFpCollectionAmount !== null && (!/^\d{1,12}(\.\d{1,2})?$/.test(input.expectedFpCollectionAmount) ||
    !input.customerCurrencyCode || !["USD", "EUR", "GBP", "EGP"].includes(input.customerCurrencyCode))) {
    throw new BookingDraftConflictError("Expected FP collection needs a nonnegative amount and USD, EUR, GBP, or EGP currency.");
  }
  for (const code of [input.customerCurrencyCode, input.settlementCurrencyCode]) {
    if (code !== null && !/^[A-Z]{3}$/.test(code)) {
      throw new BookingDraftConflictError("Currency codes must use three uppercase letters.");
    }
  }
  if (input.requestedCapacityUnits !== null &&
    (!Number.isInteger(input.requestedCapacityUnits) || input.requestedCapacityUnits < 1 || input.requestedCapacityUnits > 10000)) {
    throw new BookingDraftConflictError("Capacity units must be between 1 and 10000.");
  }
  const quantities = input.selectedOptionQuantities ?? {};
  const passengerQuantities = input.selectedOptionPassengerQuantities;
  if (passengerQuantities != null && (!selectedOptionPassengerQuantitiesSchema.safeParse(passengerQuantities).success ||
    Object.keys(passengerQuantities).some(id => !input.selectedOptionChoiceIds.includes(id))))
    throw new BookingDraftConflictError("Enter valid guest quantities for selected extra services.");
  if (!quantities || typeof quantities !== "object" || Array.isArray(quantities) || Object.keys(quantities).length > 100 ||
    Object.entries(quantities).some(([id, quantity]) => !input.selectedOptionChoiceIds.includes(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 10000))
    throw new BookingDraftConflictError("Extra-service quantities must be positive whole numbers for selected services.");
  if (new Set(input.selectedOptionChoiceIds).size !== input.selectedOptionChoiceIds.length) {
    throw new BookingDraftConflictError("Select each option only once.");
  }
}

export class BookingDraftService {
  constructor(private readonly repository: BookingDraftRepository) {}

  async list(scopePartnerCompanyId: string | null): Promise<readonly BookingDraftRecord[]> {
    return this.repository.list(scopePartnerCompanyId);
  }

  async page(scopePartnerCompanyId: string | null, page: number, pageSize: number) {
    const [items, total] = await Promise.all([
      this.repository.list(scopePartnerCompanyId, (page - 1) * pageSize, pageSize),
      this.repository.count(scopePartnerCompanyId),
    ]);
    return { items, total, page, pageSize, hasMore: page * pageSize < total };
  }

  async cursorPage(scopePartnerCompanyId: string | null, cursor: string | null, pageSize: number,
    filter: BookingListFilter = {}) {
    const [found, total] = await Promise.all([
      this.repository.list(scopePartnerCompanyId, 0, pageSize + 1, cursor ?? undefined, filter),
      this.repository.count(scopePartnerCompanyId, filter),
    ]);
    const items = found.slice(0, pageSize);
    return { items, total, hasMore: found.length > pageSize,
      nextCursor: found.length > pageSize ? items[items.length - 1]?.id ?? null : null };
  }

  async get(id: string, scopePartnerCompanyId: string | null): Promise<BookingDraftRecord> {
    const draft = await this.repository.findById(id, scopePartnerCompanyId);
    if (!draft) throw new BookingDraftNotFoundError();
    return draft;
  }

  private async validateSelection(partnerCompanyId: string, input: BookingDraftInput, previousProductId: string | null = null): Promise<void> {
    validateBookingDraft(input);
    if (input.productId !== null && input.productId !== previousProductId &&
      !await this.repository.productIsPublished(input.productId)) {
      throw new BookingDraftConflictError("Select a published product.");
    }
    if (input.productId && !await this.repository.productIsAccessible(input.productId, partnerCompanyId, input.serviceDate)) {
      throw new BookingDraftConflictError("This partner does not have tour access on the selected service date.");
    }
    if (input.settlementCurrencyCode !== null &&
      !await this.repository.settlementCurrencyIsEnabled(input.settlementCurrencyCode)) {
      throw new BookingDraftConflictError("Select an enabled settlement currency.");
    }
  }

  async create(partnerCompanyId: string, input: BookingDraftInput, actorId: string): Promise<BookingDraftRecord> {
    await checkAndApplyScheduledCurrency(partnerCompanyId);
    input = simpleBookingInput(input);
    if (!await this.repository.partnerIsActive(partnerCompanyId)) {
      throw new BookingDraftConflictError("The Partner company must be active to create a booking draft.");
    }
    await this.validateSelection(partnerCompanyId, input);
    if (input.passengers?.length) {
      const policy = input.productId ? await this.repository.passengerFieldPolicy(input.productId) : null;
      if (!policy) throw new BookingDraftConflictError("Choose a product before entering passenger details.");
      validatePassengers(input.passengers, input.adultCount + input.childCount + input.infantCount,
        { ...policy, passengerNameMode: "OPTIONAL" }, false, input.serviceDate ? new Date(`${input.serviceDate}T00:00:00Z`) : null);
    }
    return this.repository.create(partnerCompanyId, input, actorId);
  }

  async update(id: string, scopePartnerCompanyId: string | null, expectedVersion: number, input: BookingDraftInput, actorId: string): Promise<BookingDraftRecord> {
    const existing = await this.get(id, scopePartnerCompanyId);
    if ((existing.businessRulesVersion ?? 1) >= 2) input = simpleBookingInput(input);
    const passengers = input.passengers ? preserveHiddenIdentities(input.passengers, existing.passengers) : existing.passengers;
    if (input.productId !== existing.productId && passengers.length) {
      throw new BookingDraftConflictError("Clear passenger details before changing the product.");
    }
    if (!await this.repository.partnerIsActive(existing.partnerCompanyId)) {
      throw new BookingDraftConflictError("The Partner company must be active to update a booking draft.");
    }
    const documentOrdinals = await this.repository.activeDocumentOrdinals(id);
    if (documentOrdinals.length && input.productId !== existing.productId) {
      throw new BookingDraftConflictError("Remove uploaded documents before changing the product.");
    }
    const passengerCount = input.adultCount + input.childCount + input.infantCount;
    if (documentOrdinals.some((ordinal) => ordinal !== null && ordinal >= passengerCount)) {
      throw new BookingDraftConflictError("Remove documents for passengers above the new passenger count.");
    }
    await this.validateSelection(existing.partnerCompanyId, input, existing.productId);
    if (passengers.length) {
      const policy = input.productId ? await this.repository.passengerFieldPolicy(input.productId) : null;
      if (!policy) throw new BookingDraftConflictError("Choose a product before entering passenger details.");
      validatePassengers(passengers, passengerCount, { ...policy, passengerNameMode: "OPTIONAL" }, false,
        input.serviceDate ? new Date(`${input.serviceDate}T00:00:00Z`) : null);
    }
    const saved = await this.repository.update(id, scopePartnerCompanyId, expectedVersion,
      { ...input, passengers }, actorId);
    if (!saved) throw new BookingDraftConflictError("This draft changed in another session. Reload it before saving.");
    return saved;
  }

  async delete(id: string, scopePartnerCompanyId: string | null): Promise<void> {
    await this.get(id, scopePartnerCompanyId);
    if (!await this.repository.delete(id, scopePartnerCompanyId)) {
      throw new BookingDraftConflictError("Only a draft with no uploaded documents or submitted history can be deleted.");
    }
  }
}
