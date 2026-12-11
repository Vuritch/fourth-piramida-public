import { database, databaseSchemaSql } from "../../database.js";
import { recordAudit } from "../audit/audit-recording.js";
import { bookingListWhere, type BookingListFilter } from "./booking-list-filter.js";
import type { BookingDraftInput, BookingDraftRecord, BookingDraftRepository } from "./booking-draft.service.js";
import { normalizeBookingPassengers, protectBookingPassengers, type PassengerFieldPolicy } from "./booking-passengers.js";
import { partnerCanBookProduct } from "../catalog/product-partner-access.js";
import { validateBookingTags } from "./booking-tags.js";
import { generateBookingReference } from "./booking-reference.js";
import { Prisma } from "@fourth-piramida/database";
import type { PassengerQuantities } from "./booking-extra-services.js";

type BookingRow = Readonly<{
  id: string; partnerCompanyId: string; productId: string | null;
  officialReference: string | null; approvalStatus: string;
  serviceDate: Date | null; departureLocalTime: string | null;
  guestLanguageCode: string;
  adultCount: number; childCount: number; infantCount: number;
  passengers: unknown;
  leadGuestName: string | null; leadGuestPhone: string | null; leadGuestEmail: string | null;
  partnerReference: string | null; notes: string | null;
  tagIds: string[]; customTags: string[];
  customerCollectionMode: string;
  customerCurrencyCode: string | null;
  customerSellingAmount: { toFixed: (digits: number) => string } | null;
  declaredPartnerCollectionAmount: { toFixed: (digits: number) => string } | null;
  expectedFpCollectionAmount: { toFixed: (digits: number) => string } | null;
  settlementCurrencyCode: string | null;
  pickupHotelName: string | null;
  roomNumber: string | null;
  requestedCapacityUnits: number | null; selectedOptionChoiceIds: string[]; promotionCode: string | null;
  selectedOptionQuantities: unknown;
  selectedOptionPassengerQuantities?: unknown;
  version: number; createdByUserId: string; updatedByUserId: string;
  businessRulesVersion: number;
  createdAt: Date; updatedAt: Date;
}>;

export function mapDraft(row: BookingRow): BookingDraftRecord {
  if (row.approvalStatus !== "DRAFT" && row.approvalStatus !== "CHANGES_REQUESTED") {
    throw new Error("Only editable bookings may be returned by this repository.");
  }
  return {
    id: row.id, partnerCompanyId: row.partnerCompanyId, businessRulesVersion: row.businessRulesVersion,
    officialReference: row.officialReference,
    approvalStatus: row.approvalStatus as "DRAFT" | "CHANGES_REQUESTED",
    productId: row.productId,
    serviceDate: row.serviceDate?.toISOString().slice(0, 10) ?? null,
    departureLocalTime: row.departureLocalTime,
    guestLanguageCode: row.guestLanguageCode,
    adultCount: row.adultCount, childCount: row.childCount, infantCount: row.infantCount,
    passengers: normalizeBookingPassengers(row.passengers),
    leadGuestName: row.leadGuestName, leadGuestPhone: row.leadGuestPhone,
    leadGuestEmail: row.leadGuestEmail, partnerReference: row.partnerReference,
    notes: row.notes, tagIds: row.tagIds, customTags: row.customTags,
    customerCollectionMode: row.customerCollectionMode as "PARTNER" | "FOURTH_PIRAMIDA",
    customerCurrencyCode: row.customerCurrencyCode?.trim() ?? null,
    customerSellingAmount: row.customerSellingAmount?.toFixed(2) ?? null,
    declaredPartnerCollectionAmount: row.declaredPartnerCollectionAmount?.toFixed(2) ?? null,
    expectedFpCollectionAmount: row.expectedFpCollectionAmount?.toFixed(2) ?? null,
    settlementCurrencyCode: row.settlementCurrencyCode?.trim() ?? null,
    pickupHotelName: row.pickupHotelName,
    roomNumber: row.roomNumber,
    requestedCapacityUnits: row.requestedCapacityUnits,
    selectedOptionQuantities: row.selectedOptionQuantities as Record<string, number>,
    selectedOptionPassengerQuantities: row.selectedOptionPassengerQuantities as PassengerQuantities | null,
    selectedOptionChoiceIds: row.selectedOptionChoiceIds, promotionCode: row.promotionCode,
    version: row.version, createdByUserId: row.createdByUserId,
    updatedByUserId: row.updatedByUserId, createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

function draftFields(input: BookingDraftInput) {
  return {
    productId: input.productId,
    serviceDate: input.serviceDate ? new Date(`${input.serviceDate}T00:00:00.000Z`) : null,
    departureLocalTime: input.departureLocalTime,
    ...(input.guestLanguageCode ? { guestLanguageCode: input.guestLanguageCode } : {}),
    adultCount: input.adultCount, childCount: input.childCount, infantCount: input.infantCount,
    passengers: protectBookingPassengers(input.passengers ?? []),
    leadGuestName: input.leadGuestName, leadGuestPhone: input.leadGuestPhone,
    leadGuestEmail: input.leadGuestEmail, partnerReference: input.partnerReference,
    notes: input.notes, ...(input.tagIds ? { tagIds: [...new Set(input.tagIds)] } : {}), ...(input.customTags ? { customTags: [...new Set(input.customTags.map((tag)=>tag.trim()).filter(Boolean))] } : {}),
    ...(input.customerCollectionMode ? { customerCollectionMode: input.customerCollectionMode } : {}),
    customerCurrencyCode: input.customerCurrencyCode,
    customerSellingAmount: input.customerSellingAmount,
    declaredPartnerCollectionAmount: input.declaredPartnerCollectionAmount,
    expectedFpCollectionAmount: input.expectedFpCollectionAmount,
    settlementCurrencyCode: input.settlementCurrencyCode,
    ...(input.pickupHotelName !== undefined ? { pickupHotelName: input.pickupHotelName } : {}),
    roomNumber: input.roomNumber,
    requestedCapacityUnits: input.requestedCapacityUnits,
    selectedOptionQuantities: { ...(input.selectedOptionQuantities ?? {}) },
    ...(input.selectedOptionPassengerQuantities !== undefined ? {
      selectedOptionPassengerQuantities: input.selectedOptionPassengerQuantities === null ? Prisma.DbNull : input.selectedOptionPassengerQuantities,
    } : {}),
    selectedOptionChoiceIds: [...input.selectedOptionChoiceIds], promotionCode: input.promotionCode,
  };
}

export class PrismaBookingDraftRepository implements BookingDraftRepository {
  async productIsAccessible(productId: string, partnerCompanyId: string, serviceDate: string | null) {
    return partnerCanBookProduct(productId, partnerCompanyId, serviceDate ? new Date(`${serviceDate}T00:00:00Z`) : undefined);
  }
  async passengerFieldPolicy(productId: string): Promise<PassengerFieldPolicy | null> {
    return database.product.findUnique({ where: { id: productId }, select: {
      passengerNameMode: true, nationalityMode: true, birthDateMode: true,
      identityNumberMode: true, identityExpiryMode: true } });
  }
  async partnerIsActive(partnerCompanyId: string): Promise<boolean> {
    const partner = await database.partnerCompany.findUnique({
      where: { id: partnerCompanyId }, select: { status: true },
    });
    return partner?.status === "ACTIVE";
  }

  async productIsPublished(productId: string): Promise<boolean> {
    const product = await database.product.findUnique({
      where: { id: productId }, select: { status: true },
    });
    return product?.status === "PUBLISHED";
  }

  async settlementCurrencyIsEnabled(code: string): Promise<boolean> {
    const currency = await database.settlementCurrency.findUnique({
      where: { code }, select: { isEnabled: true },
    });
    return currency?.isEnabled === true;
  }

  async activeDocumentOrdinals(bookingId: string): Promise<readonly (number | null)[]> {
    const rows = await database.bookingDocument.findMany({
      where: { bookingId, deletedAt: null }, select: { passengerOrdinal: true },
    });
    return rows.map((row) => row.passengerOrdinal);
  }

  async list(scopePartnerCompanyId: string | null, offset = 0, limit = 100,
    cursor?: string, filter: BookingListFilter = {}): Promise<readonly BookingDraftRecord[]> {
    const rows = await database.booking.findMany({
      where: { AND: [bookingListWhere(filter),
        { approvalStatus: { in: ["DRAFT", "CHANGES_REQUESTED"] } }],
        ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: limit,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip: offset }),
    });
    return rows.map(mapDraft);
  }

  async count(scopePartnerCompanyId: string | null, filter: BookingListFilter = {}): Promise<number> {
    return database.booking.count({ where: { AND: [bookingListWhere(filter),
      { approvalStatus: { in: ["DRAFT", "CHANGES_REQUESTED"] } }],
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) } });
  }

  async findById(id: string, scopePartnerCompanyId: string | null): Promise<BookingDraftRecord | null> {
    const row = await database.booking.findFirst({
      where: { id, approvalStatus: { in: ["DRAFT", "CHANGES_REQUESTED"] },
        ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
    });
    return row ? mapDraft(row) : null;
  }

  async create(partnerCompanyId: string, input: BookingDraftInput, actorId: string): Promise<BookingDraftRecord> {
    return await database.$transaction(async (tx) => {
      if (input.tagIds) await validateBookingTags(tx, input.tagIds);
      const officialReference = await generateBookingReference(tx);
      const fields=draftFields({ ...input, selectedOptionPassengerQuantities: input.selectedOptionPassengerQuantities ?? {} });
      const row = await tx.booking.create({
        data: {
          partnerCompanyId,
          officialReference,
          ...fields,
          businessRulesVersion: 2,
          createdByUserId: actorId,
          updatedByUserId: actorId,
        },
      });
      await recordAudit(tx,{category:'BOOKING',entityType:'BOOKING',entityId:row.id,actorId,partnerCompanyId,action:'BOOKING_CREATED',after:Object.fromEntries(Object.entries(row).filter(([key])=>key in fields)),context:{bookingReference:row.officialReference}});
      return mapDraft(row);
    });
  }

  async update(id: string, scopePartnerCompanyId: string | null, expectedVersion: number, input: BookingDraftInput, actorId: string): Promise<BookingDraftRecord | null> {
    return database.$transaction(async tx=>{
    await tx.$executeRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.bookings WHERE id=$1::uuid FOR UPDATE`,id);
    const before=await tx.booking.findFirst({where:{id,approvalStatus:{in:['DRAFT','CHANGES_REQUESTED']},version:expectedVersion,...(scopePartnerCompanyId?{partnerCompanyId:scopePartnerCompanyId}:{})}});
    if(!before)return null;
    if(input.tagIds)await validateBookingTags(tx,input.tagIds,before.tagIds??[]);
    const fields=draftFields(input);
    // Older editors may send null for an unknown field. Preserve an explicit
    // participant selection rather than turning a new booking into legacy mode.
    if (input.selectedOptionPassengerQuantities === null && before.selectedOptionPassengerQuantities !== null)
      delete fields.selectedOptionPassengerQuantities;
    const changed = await tx.booking.updateMany({
      where: {
        id, approvalStatus: { in: ["DRAFT", "CHANGES_REQUESTED"] }, version: expectedVersion,
        ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}),
        documents: { none: input.productId === null ? { deletedAt: null } : { deletedAt: null, OR: [
          { requirement: { productId: { not: input.productId } } },
          { passengerOrdinal: { gte: input.adultCount + input.childCount + input.infantCount } },
        ] } },
      },
      data: { ...fields, updatedByUserId: actorId, version: { increment: 1 } },
    });
    if (changed.count !== 1) return null;
    const after=await tx.booking.findUniqueOrThrow({where:{id}});
    const pick=(row:typeof after)=>Object.fromEntries(Object.entries(row).filter(([key])=>key in fields));
    await recordAudit(tx,{category:'BOOKING',entityType:'BOOKING',entityId:id,actorId,partnerCompanyId:after.partnerCompanyId,action:'BOOKING_DRAFT_UPDATED',before:pick(before),after:pick(after),context:{bookingReference:after.officialReference}});
    return mapDraft(after);
    });
  }

  async delete(id: string, scopePartnerCompanyId: string | null): Promise<boolean> {
    return database.$transaction(async tx=>{
    await tx.$executeRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.bookings WHERE id=$1::uuid FOR UPDATE`,id);
    const before=await tx.booking.findFirst({where:{id,approvalStatus:'DRAFT',...(scopePartnerCompanyId?{partnerCompanyId:scopePartnerCompanyId}:{})}});
    if(!before)return false;
    const deleted = await tx.booking.deleteMany({
      where: {
        id,
        approvalStatus: "DRAFT",
        documents: { none: {} },
        ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}),
      },
    });
    if(deleted.count===1)await recordAudit(tx,{category:'BOOKING',entityType:'BOOKING',entityId:id,partnerCompanyId:before.partnerCompanyId,action:'BOOKING_DRAFT_DELETED',before:{approvalStatus:before.approvalStatus,productId:before.productId,adultCount:before.adultCount,childCount:before.childCount,infantCount:before.infantCount},after:{status:'DELETED'},context:{bookingReference:before.officialReference}});
    return deleted.count === 1;
    });
  }
}
