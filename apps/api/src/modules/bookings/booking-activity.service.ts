import { selectedOptionPassengerQuantitiesSchema } from "./booking-extra-services.js";
import { z } from "zod";
import { database, databaseSchemaSql } from "../../database.js";
import { BookingLifecycleNotFoundError } from "./booking-lifecycle.service.js";
import { travelerChangeValues } from "./booking-traveler-change-values.js";
import { requestAccess } from "../../access-context.js";
import { hasPermission } from "@fourth-piramida/access";

export class BookingActivityInputError extends Error {}
export const bookingActivityCategories = ["ALL", "CHANGES", "STATUS", "DOCUMENTS", "OPERATIONS", "FINANCE"] as const;
export type BookingActivityCategory = typeof bookingActivityCategories[number];
const categorySources: Record<Exclude<BookingActivityCategory, "ALL">, string[]> = {
  CHANGES: ["AMENDMENT_REQUEST", "AMENDMENT_DECISION", "AMENDMENT_REVIEW", "CORRECTION"],
  STATUS: ["BOOKING", "LIFECYCLE", "EXCEPTION_REQUEST", "EXCEPTION_DECISION", "STATUS_CORRECTION", "RESTORATION_REQUEST"],
  DOCUMENTS: ["DOCUMENT", "WAIVER"], OPERATIONS: ["CAPACITY", "OPERATIONAL", "PICKUP"],
  FINANCE: ["COMMERCIAL_SNAPSHOT", "COMMERCIAL_REVISION", "LEDGER", "COLLECTION", "PARTNER_TRANSFER"],
};
const cursorSchema = z.object({ bookingId: z.uuid(), scope: z.uuid().nullable(),
  asOf: z.iso.datetime(), at: z.iso.datetime(), source: z.string().max(40), id: z.uuid(),
  category: z.enum(bookingActivityCategories).default("ALL") }).strict();
type ActivityRow = { id: string; at: Date; source: string; type: string; actor_id: string | null;
  actor_name: string | null; actor_role: string | null; actor_company: string | null;
  reason: string | null; before: unknown; after: unknown; detail: string | null };

// Extend the established Audit Center's immutable-source projection, with each
// branch scoped to one authorized Booking before sorting/pagination.
export const bookingActivityQuery = `WITH events AS (
 SELECT id, created_at AS at, 'BOOKING'::text AS source, 'BOOKING_CREATED'::text AS type,
   created_by_user_id AS actor_id, NULL::text AS reason, NULL::jsonb AS before, NULL::jsonb AS after, NULL::text AS detail
 FROM bookings WHERE id=$1::uuid
 UNION ALL
 SELECT id, created_at, 'LIFECYCLE', 'BOOKING_' || to_status::text, actor_id, reason,
   jsonb_build_object('approvalStatus',from_status), jsonb_build_object('approvalStatus',to_status), NULL
 FROM booking_lifecycle_events WHERE booking_id=$1::uuid
 UNION ALL
 SELECT a.id, a.requested_at, 'AMENDMENT_REQUEST', 'AMENDMENT_REQUESTED', a.requested_by_id, a.request_reason,
   NULL, a.proposed_fields, (SELECT e.detail FROM administrative_audit_events e WHERE e.entity_type='BOOKING_AMENDMENT'
     AND e.entity_id=a.id AND e.action='AMENDMENT_REQUESTED' ORDER BY e.created_at,e.id LIMIT 1)
 FROM booking_amendments a WHERE a.booking_id=$1::uuid
 UNION ALL
 SELECT a.id, a.decided_at, 'AMENDMENT_DECISION', CASE WHEN a.status='INVALIDATED' AND a.decision_reason LIKE 'Partner withdrew%' THEN 'AMENDMENT_WITHDRAWN' ELSE 'AMENDMENT_' || a.status END, a.decided_by_id, a.decision_reason,
   COALESCE(c.before,'{}'::jsonb) || jsonb_build_object('status','PENDING'),
   COALESCE(c.after,'{}'::jsonb) || jsonb_build_object('status',a.status), NULL
 FROM booking_amendments a LEFT JOIN LATERAL (SELECT e.before,e.after FROM booking_admin_correction_events e
   WHERE a.status='APPLIED' AND e.booking_id=a.booking_id AND e.after->>'appliedAmendmentId'=a.id::text ORDER BY e.created_at,e.id LIMIT 1) c ON true
 WHERE a.booking_id=$1::uuid AND a.decided_at IS NOT NULL
 UNION ALL
 SELECT e.id,e.created_at,'CORRECTION',e.action,e.actor_id,e.detail::jsonb->>'reason',e.detail::jsonb->'before',e.detail::jsonb->'after',NULL
 FROM administrative_audit_events e WHERE e.entity_type='BOOKING' AND e.entity_id=$1::uuid AND e.action IN ('BOOKING_REQUEST_UPDATED', 'BOOKING_DRAFT_UPDATED')
 UNION ALL
 SELECT e.id,e.created_at,'AMENDMENT_REVIEW',e.action,e.actor_id,NULL,e.detail::jsonb->'before',e.detail::jsonb->'after',e.detail
 FROM administrative_audit_events e JOIN booking_amendments a ON a.id=e.entity_id
 WHERE a.booking_id=$1::uuid AND e.entity_type='BOOKING_AMENDMENT' AND e.action='AMENDMENT_REVISED'
 UNION ALL
 SELECT e.id,e.created_at,'AMENDMENT_REVIEW',e.action,e.actor_id,NULL,NULL,NULL,NULL
 FROM administrative_audit_events e JOIN booking_amendments a ON a.id=e.entity_id
 WHERE a.booking_id=$1::uuid AND e.entity_type='BOOKING_AMENDMENT' AND e.action='AMENDMENT_REVIEW_STARTED'
 UNION ALL
 SELECT id,created_at,'CORRECTION',CASE WHEN after ? 'consumedOptionChoiceIds' THEN 'EXTRA_SERVICE_CONSUMED' ELSE 'BOOKING_UPDATED' END,
   actor_id,CASE WHEN $2::boolean THEN reason ELSE NULL END,before,after,NULL
 FROM booking_admin_correction_events WHERE booking_id=$1::uuid
   AND NOT (after ? 'amendmentId')
   AND NOT EXISTS (SELECT 1 FROM booking_amendments a WHERE a.booking_id=$1::uuid AND a.id::text=after->>'appliedAmendmentId'
     AND a.status='APPLIED' AND a.decided_at IS NOT NULL)
   AND ($2::boolean OR (before || after) ?| ARRAY['productId','serviceDate','departureLocalTime','adultCount','childCount','infantCount',
      'roomNumber','pickupHotelName','guestLanguageCode','customerCollectionMode','expectedFpCollectionAmount','selectedOptionChoiceIds',
      'selectedOptionQuantities','selectedOptionPassengerQuantities','consumedOptionChoiceIds','leadGuestName','leadGuestPhone','partnerReference','passengers','tagIds','customTags'])
 UNION ALL
 SELECT id,created_at,'CAPACITY','CAPACITY_' || status::text,actor_id,CASE WHEN $2::boolean THEN reason ELSE NULL END,
   NULL,jsonb_build_object('status',status),NULL FROM capacity_reservation_events WHERE booking_id=$1::uuid
 UNION ALL
 SELECT e.id,e.created_at,'DOCUMENT',e.action,e.actor_id,NULL,NULL,
   jsonb_build_object('documentType',r.code,'documentTitle',r.title,'passengerOrdinal',d.passenger_ordinal),e.detail
 FROM administrative_audit_events e JOIN booking_documents d ON d.id=e.entity_id JOIN product_document_requirements r ON r.id=d.requirement_id
 WHERE d.booking_id=$1::uuid AND e.entity_type='booking_document'
   AND ($2::boolean OR r.visibility='PARTNER_AND_PLATFORM')
   AND e.action IN ('DOCUMENT_UPLOADED','DOCUMENT_APPROVED','DOCUMENT_REJECTED','DOCUMENT_REMOVED','DOCUMENT_REMOVAL_REQUESTED')
 UNION ALL
 SELECT id,created_at,'WAIVER','REQUIREMENT_WAIVED',actor_id,reason,NULL,jsonb_build_object('requirementKey',requirement_key),NULL
 FROM booking_requirement_waivers WHERE booking_id=$1::uuid AND ($2::boolean OR requirement_key IN ('room-number','hotel-name') OR
   EXISTS (SELECT 1 FROM product_document_requirements r WHERE r.visibility='PARTNER_AND_PLATFORM' AND requirement_key LIKE 'document:' || r.id::text || ':%'))
 UNION ALL
 SELECT id,created_at,'OPERATIONAL',action,actor_id,NULL,NULL,NULL,detail
 FROM administrative_audit_events WHERE entity_id=$1::uuid AND entity_type IN ('BOOKING','booking')
   AND action IN ('BOOKING_READINESS_UPDATED','BOOKING_MISSING_REQUIREMENTS_WARNED','OPERATIONALLY_COMPLETED','BOOKING_WITHDRAWN')
   AND (action <> 'BOOKING_WITHDRAWN' OR NOT EXISTS (SELECT 1 FROM booking_lifecycle_events l WHERE l.booking_id=$1::uuid AND l.to_status='WITHDRAWN'))
 UNION ALL
 SELECT id,requested_at,'EXCEPTION_REQUEST',kind::text || '_REQUESTED',requested_by_id,request_note,NULL,
   jsonb_build_object('affectedAdultCount',affected_adult_count,'affectedChildCount',affected_child_count,'affectedInfantCount',affected_infant_count),NULL
 FROM booking_exception_cases WHERE booking_id=$1::uuid
 UNION ALL
 SELECT id,decided_at,'EXCEPTION_DECISION',kind::text || '_' || status::text,decided_by_id,decision_reason,
   jsonb_build_object('status','PENDING'),jsonb_build_object('status',status,'affectedAdultCount',affected_adult_count,'affectedChildCount',affected_child_count,'affectedInfantCount',affected_infant_count),NULL
 FROM booking_exception_cases WHERE booking_id=$1::uuid AND decided_at IS NOT NULL
 UNION ALL
 SELECT id,created_at,'STATUS_CORRECTION',operation || '_' || target_status,actor_id,reason,
   jsonb_build_object('status',before->>'status','counts',before->'counts'),
   jsonb_build_object('status',target_status,'counts',after->'afterCounts','restoredEntitlement',after->>'restoredEntitlement'),NULL
 FROM booking_status_corrections WHERE booking_id=$1::uuid
 UNION ALL
 SELECT id,created_at,'RESTORATION_REQUEST','RESTORATION_' || status,actor_id,reason,NULL,jsonb_build_object('status',status),NULL
 FROM booking_restoration_request_events WHERE booking_id=$1::uuid
 UNION ALL
 SELECT booking_id,confirmed_at,'COMMERCIAL_SNAPSHOT','COMMERCIAL_ACCEPTED',confirmed_by_user_id,NULL,NULL,
   jsonb_build_object('settlementAmount',settlement_amount::text,'settlementCurrencyCode',settlement_currency_code),NULL
 FROM booking_commercial_snapshots WHERE booking_id=$1::uuid
 UNION ALL
 SELECT r.id,r.confirmed_at,'COMMERCIAL_REVISION','COMMERCIAL_REVISED',r.confirmed_by_user_id,
   CASE WHEN $2::boolean THEN r.adjustment_reason ELSE NULL END,
   COALESCE((SELECT jsonb_build_object('settlementAmount',p.settlement_amount::text,'settlementCurrencyCode',p.settlement_currency_code,'bookingVersion',p.booking_version)
     FROM booking_commercial_revisions p WHERE p.booking_id=r.booking_id AND p.booking_version<r.booking_version ORDER BY p.booking_version DESC LIMIT 1),
     (SELECT jsonb_build_object('settlementAmount',s.settlement_amount::text,'settlementCurrencyCode',s.settlement_currency_code) FROM booking_commercial_snapshots s WHERE s.booking_id=r.booking_id)),
   jsonb_build_object('settlementAmount',r.settlement_amount::text,'settlementCurrencyCode',r.settlement_currency_code,'bookingVersion',r.booking_version),NULL
 FROM booking_commercial_revisions r WHERE r.booking_id=$1::uuid
 UNION ALL
 SELECT id,created_at,'PICKUP','PICKUP_ASSIGNED',actor_id,CASE WHEN $2::boolean THEN reason ELSE NULL END,before,after,NULL
 FROM booking_pickup_assignment_events WHERE booking_id=$1::uuid
 UNION ALL
 SELECT id,posted_at,'LEDGER',type::text,created_by_user_id,CASE WHEN $2::boolean THEN memo ELSE NULL END,NULL,
   jsonb_build_object('amount',signed_amount::text,'currencyCode',currency_code),NULL FROM ledger_entries WHERE booking_id=$1::uuid AND ($2::boolean OR partner_company_id=$8::uuid)
 UNION ALL
 SELECT id,created_at,'COLLECTION','COLLECTION_' || kind::text,recorded_by_user_id,note,NULL,
   jsonb_build_object('amount',signed_amount::text,'currencyCode',currency_code),NULL
 FROM booking_customer_collections WHERE booking_id=$1::uuid AND $2::boolean
 UNION ALL
 SELECT id,created_at,'PARTNER_TRANSFER','TRANSFER_' || kind::text,recorded_by_user_id,NULL,NULL,
   jsonb_build_object('amount',amount::text,'currencyCode',currency_code),NULL
 FROM partner_money_transfers WHERE booking_id=$1::uuid AND ($2::boolean OR partner_company_id=$8::uuid)
)
SELECT e.*,u.name AS actor_name,u.role::text AS actor_role,u.partner_company_id AS actor_company
FROM events e LEFT JOIN "user" u ON u.id=e.actor_id
WHERE e.at <= $3::timestamptz AND ($4::timestamptz IS NULL OR (e.at,e.source,e.id) < ($4::timestamptz,$5::text,$6::uuid))
ORDER BY e.at DESC,e.source DESC,e.id DESC LIMIT $7::int`;

const labels: Record<string, string> = {
  BOOKING_CREATED: "Booking created", BOOKING_SUBMITTED: "Booking submitted", BOOKING_CONFIRMED: "Booking confirmed",
  BOOKING_UNDER_REVIEW: "Booking review started", BOOKING_CHANGES_REQUESTED: "Booking changes requested",
  BOOKING_RESUBMITTED: "Booking resubmitted", BOOKING_REJECTED: "Booking rejected", BOOKING_WITHDRAWN: "Booking withdrawn",
  AMENDMENT_REQUESTED: "Amendment requested", AMENDMENT_REVIEW_STARTED: "Amendment review started",
  AMENDMENT_REVISED: "Requested changes updated", BOOKING_REQUEST_UPDATED: "Booking updated before confirmation",
  BOOKING_DRAFT_UPDATED: "Booking revised by partner",
  AMENDMENT_WITHDRAWN: "Requested changes withdrawn",
  AMENDMENT_APPLIED: "Amendment approved and applied", AMENDMENT_REJECTED: "Amendment rejected", AMENDMENT_INVALIDATED: "Amendment closed",
  BOOKING_UPDATED: "Booking details updated", EXTRA_SERVICE_CONSUMED: "Extra service marked consumed",
  DOCUMENT_UPLOADED: "Document uploaded", DOCUMENT_APPROVED: "Document accepted", DOCUMENT_REJECTED: "Document rejected",
  DOCUMENT_REMOVED: "Document removed", DOCUMENT_REMOVAL_REQUESTED: "Document removal requested",
  REQUIREMENT_WAIVED: "Requirement waived", BOOKING_READINESS_UPDATED: "Readiness changed",
  BOOKING_MISSING_REQUIREMENTS_WARNED: "Missing requirements warning", OPERATIONALLY_COMPLETED: "Tour completed",
  COMMERCIAL_ACCEPTED: "Commercial terms accepted", COMMERCIAL_REVISED: "Commercial terms revised",
  CAPACITY_HELD: "Capacity held", CAPACITY_CONFIRMED: "Capacity confirmed", CAPACITY_RELEASED: "Capacity released",
  PICKUP_ASSIGNED: "Pickup details updated", CANCELLATION_REQUESTED: "Cancellation requested",
  CANCELLATION_APPROVED: "Cancellation approved", CANCELLATION_REJECTED: "Cancellation rejected",
  NO_SHOW_REQUESTED: "Cancellation requested", NO_SHOW_APPROVED: "Cancellation approved", NO_SHOW_REJECTED: "Cancellation rejected",
  CANCELLATION_APPLIED: "Cancellation applied", CANCELLATION_WAIVED: "Cancellation waived", CANCELLATION_OVERRIDDEN: "Cancellation overridden",
  NO_SHOW_APPLIED: "Cancellation applied", NO_SHOW_WAIVED: "Cancellation waived", NO_SHOW_OVERRIDDEN: "Cancellation overridden",
};
const safeFields = new Set(["approvalStatus", "status", "readinessStatus", "completionStatus", "productId", "serviceDate", "departureLocalTime",
  "adultCount", "childCount", "infantCount", "roomNumber", "pickupHotelName", "guestLanguageCode", "customerCollectionMode", "expectedFpCollectionAmount",
  "customerCurrencyCode", "settlementAmount", "settlementCurrencyCode", "bookingVersion", "amount", "currencyCode", "reviewVersion", "requirementKey", "serviceStartsAt", "serviceEndsAt", "serviceTimeZone",
  "leadGuestName", "leadGuestPhone", "leadGuestEmail", "requestedCapacityUnits", "promotionCode", "partnerReference", "pickupLocalTime", "pickupPartnerNote", "reviewStatus", "documentType", "documentTitle", "passengerOrdinal",
  "affectedAdultCount", "affectedChildCount", "affectedInfantCount"]);
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function safeValues(value: unknown, admin: boolean) {
  const result: Record<string, string | number | boolean | null | string[] | Record<string, number> | Record<string, { adultCount: number; childCount: number; infantCount: number }>> = {};
  for (const [key, item] of Object.entries(object(value))) {
    if (safeFields.has(key) || admin && ["pickupInternalNote", "notes"].includes(key)) {
      if (item === null || typeof item === "boolean" || typeof item === "number" && Number.isFinite(item)) result[key] = item;
      else if (typeof item === "string") result[key] = item.slice(0, 1000);
    } else if (["selectedOptionChoiceIds", "consumedOptionChoiceIds", "tagIds"].includes(key) && Array.isArray(item) && item.every(id => typeof id === "string" && z.uuid().safeParse(id).success)) {
      result[key] = item.slice(0, 100) as string[];
    } else if (key === "selectedOptionQuantities" && Object.keys(object(item)).length <= 100 && Object.entries(object(item)).every(([id, quantity]) => z.uuid().safeParse(id).success && Number.isInteger(quantity) && Number(quantity) >= 0 && Number(quantity) <= 10000)) {
      result[key] = item as Record<string, number>;
    } else if (key === "selectedOptionPassengerQuantities" && selectedOptionPassengerQuantitiesSchema.safeParse(item).success) {
      result[key] = selectedOptionPassengerQuantitiesSchema.parse(item);
    } else if (key === "customTags" && Array.isArray(item) && item.length <= 20 && item.every(tag => typeof tag === "string" && tag.length <= 80)) {
      result[key] = item as string[];
    } else if (key === "passengers" && Array.isArray(item)) {
      // Project only fields editable by amendments. Never return identity, storage or private passenger payloads.
      Object.assign(result, travelerChangeValues(item, object(value)));
    } else if (key === "priceAdjustment" && admin && item === null) {
      result["priceAdjustmentKind"] = null; result["priceAdjustmentValue"] = null;
    } else if (key === "priceAdjustment" && admin && item !== null) {
      const adjustment = object(item);
      if (typeof adjustment["kind"] === "string" && typeof adjustment["value"] === "string") {
        result["priceAdjustmentKind"] = adjustment["kind"].slice(0, 40);
        result["priceAdjustmentValue"] = adjustment["value"].slice(0, 40);
      }
    }
  }
  return Object.keys(result).length ? result : null;
}
export class BookingActivityService {
  async list(bookingId: string, scope: string | null, cursor?: string, limit = 30, category: BookingActivityCategory = "ALL") {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new BookingActivityInputError("Choose a valid activity page size.");
    if (!bookingActivityCategories.includes(category)) throw new BookingActivityInputError("Choose a valid activity category.");
    let boundary: z.infer<typeof cursorSchema> | undefined;
    if (cursor) {
      try { boundary = cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))); }
      catch { throw new BookingActivityInputError("The activity cursor is invalid."); }
      if (boundary.bookingId !== bookingId || boundary.scope !== scope) throw new BookingActivityInputError("The activity cursor belongs to a different Booking or scope.");
      if (boundary.category !== category) throw new BookingActivityInputError("The activity cursor belongs to a different history category.");
      if (Date.parse(boundary.asOf) > Date.now() + 5000 || Date.parse(boundary.at) > Date.parse(boundary.asOf)) throw new BookingActivityInputError("The activity cursor is invalid.");
    }
    const asOf = boundary?.asOf ?? new Date().toISOString();
    return database.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${databaseSchemaSql}`);
      const booking = await tx.booking.findFirst({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) },
        select: { id: true, partnerCompanyId: true, createdAt: true, lifecycleEvents: { take: 1, select: { id: true } } } });
      if (!booking) throw new BookingLifecycleNotFoundError();
      const access = requestAccess.getStore(), financeAllowed = !access || hasPermission(access, "collections.view") || hasPermission(access, "finance.view");
      let query = category === "ALL" ? bookingActivityQuery : bookingActivityQuery.replace("WHERE e.at <=", "WHERE e.source = ANY($9::text[]) AND e.at <=");
      if (!financeAllowed) query = query.replace("WHERE e.at <=", "WHERE e.source NOT IN ('LEDGER','COLLECTION','PARTNER_TRANSFER') AND e.at <=").replace("WHERE e.source = ANY", "WHERE e.source NOT IN ('LEDGER','COLLECTION','PARTNER_TRANSFER') AND e.source = ANY");
      const parameters = [bookingId, scope === null, asOf, boundary?.at ?? null, boundary?.source ?? null, boundary?.id ?? null, limit + 1, scope];
      const rows = await tx.$queryRawUnsafe<ActivityRow[]>(query, ...parameters, ...(category === "ALL" ? [] : [categorySources[category]]));
      const page = rows.slice(0, limit), last = page.at(-1);
      const items = page.map(row => {
        let payload: Record<string, unknown> = {};
        if (row.detail) { try { payload = object(JSON.parse(row.detail)); } catch { /* Older audit detail was unstructured; never expose it as JSON. */ } }
        const visibleActor = scope === null || row.actor_role === "PLATFORM_ADMIN" || row.actor_company === booking.partnerCompanyId;
        const statusKey = row.source === "DOCUMENT" ? "reviewStatus" : "readinessStatus";
        const statusValue = (value: unknown) => typeof value === "string" ? { [statusKey]: value } : object(value);
        const before = safeValues(row.before ?? statusValue(payload["before"]), scope === null);
        const after = safeValues({ ...object(row.after), ...statusValue(payload["after"]) }, scope === null);
        const reason = row.reason ?? (row.source === "DOCUMENT" || row.type === "BOOKING_WITHDRAWN" ? typeof payload["reason"] === "string" ? payload["reason"] : null : null);
        return { id: `${row.source}:${row.id}`, bookingId, type: row.type, occurredAt: row.at.toISOString(), source: row.source,
          actor: { id: visibleActor ? row.actor_id : null, name: visibleActor ? row.actor_name : null, role: visibleActor ? row.actor_role : null,
            kind: !row.actor_id && payload["source"] === "AUTOMATIC" ? "SYSTEM" : row.actor_id ? "USER" : "UNKNOWN" },
          before, after, reason: reason?.slice(0, 1000) ?? null,
          summary: labels[row.type] ?? (row.source === "LEDGER" ? "Financial movement recorded" : row.source === "COLLECTION" ? "Customer collection recorded" : row.source === "PARTNER_TRANSFER" ? "Partner transfer recorded" : "Operational event recorded"),
          detailsAvailable: Boolean(before || after || reason),
        };
      });
      // Resolve references only from the authorized, redacted page. Raw UUIDs are not useful business descriptions.
      const references = new Set<string>(), itemReferences = new Map(items.map(item => [item.id, new Set<string>()]));
      for (const item of items) for (const values of [item.before, item.after]) for (const [key, value] of Object.entries(values ?? {})) {
        const ids = key === "productId" ? [value] : ["selectedOptionChoiceIds", "consumedOptionChoiceIds", "tagIds"].includes(key) && Array.isArray(value) ? value :
          ["selectedOptionQuantities", "selectedOptionPassengerQuantities"].includes(key) ? Object.keys(object(value)) : [];
        for (const id of ids) if (typeof id === "string" && z.uuid().safeParse(id).success) { references.add(id); itemReferences.get(item.id)!.add(id); }
      }
      const ids = [...references], valueLabels: Record<string, string> = {};
      if (ids.length) {
        for (const row of await tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })) valueLabels[row.id] = row.name;
        for (const row of await tx.productOptionChoice.findMany({ where: { id: { in: ids } }, select: { id: true, label: true } })) valueLabels[row.id] = row.label;
        for (const row of await tx.bookingTag.findMany({ where: { id: { in: ids } }, select: { id: true, label: true } })) valueLabels[row.id] = row.label;
      }
      return { items: items.map(item => ({ ...item, valueLabels: Object.fromEntries([...itemReferences.get(item.id)!].flatMap(id => valueLabels[id] ? [[id, valueLabels[id]]] : [])) })), nextCursor: rows.length > limit && last ? Buffer.from(JSON.stringify({ bookingId, scope, asOf, category,
        at: last.at.toISOString(), source: last.source, id: last.id })).toString("base64url") : null,
        asOf, pageSize: limit, historyCoverage: { hasLifecycleRecords: booking.lifecycleEvents.length > 0,
          historicalDetailMayBeIncomplete: booking.lifecycleEvents.length === 0 } };
    }, { isolationLevel: "RepeatableRead", timeout: 15000 });
  }
}
