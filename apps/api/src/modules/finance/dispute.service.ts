import { isReadableUpload } from "../../storage/private-preview.js";
import { financialRequestHash } from "./financial-request.js";
import { disputeTarget, type CaseTarget } from "./dispute-targets.js";
import { permittedRecipients } from "../access/notification-access.js";
import { randomUUID, createHash } from "node:crypto";
import { basename } from "node:path";

import { database } from "../../database.js";
import { type BookingDocumentStorage, identifyDocumentMimeType } from "../bookings/booking-document-storage.js";

export type DisputeTargetType = CaseTarget;
export type DisputeAction = "REVIEW" | "REQUEST_PARTNER" | "RESPOND" | "RESOLVE" | "REJECT" | "ASSIGN" | "ESCALATE" | "REOPEN" | "LINK_CORRECTION";
export type DisputeResolutionType = "NO_CORRECTION_NEEDED" | "CORRECTION_LINKED" | "EXTERNAL_ACTION_PENDING";
export type DisputeStatus = "OPEN" | "UNDER_REVIEW" | "WAITING_FOR_PARTNER" | "RESOLVED" | "REJECTED";

export class DisputeNotFoundError extends Error {
  constructor() { super("The dispute or target was not found."); this.name = "DisputeNotFoundError"; }
}
export class DisputeConflictError extends Error {
  constructor(message: string) { super(message); this.name = "DisputeConflictError"; }
}

const activeStatuses = ["OPEN", "UNDER_REVIEW", "WAITING_FOR_PARTNER"] as const;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

function cleanName(value: string): string {
  const name = basename(value.replaceAll("\\", "/")).replace(/[\x00-\x1f\x7f]/g, "").trim();
  if (!name || name.length > 255) throw new DisputeConflictError("Provide a valid attachment file name.");
  return name;
}

export function reconstructDisputeReplayDecision(
  previous: Readonly<{ action: string; note: string | null; toStatus: DisputeStatus }>,
  metadata: Readonly<{ resolutionType?: DisputeResolutionType | undefined; correctionLedgerEntryId?: string | undefined }> = {},
): { status: DisputeStatus; outcome: DisputeResolutionType | null; correctionId: string | null } {
  if (previous.action !== "RESOLVE") {
    return { status: previous.toStatus, outcome: null, correctionId: null };
  }

  const match = previous.note?.match(/^\[Outcome:\s*(NO_CORRECTION_NEEDED|CORRECTION_LINKED|EXTERNAL_ACTION_PENDING)(?: · Correction:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))?\]/i);
  const previousOutcome = match?.[1]?.toUpperCase();
  const previousCorrection = match?.[2]?.toLowerCase() ?? null;
  if ((previousOutcome !== "NO_CORRECTION_NEEDED" && previousOutcome !== "CORRECTION_LINKED" && previousOutcome !== "EXTERNAL_ACTION_PENDING") ||
      (previousOutcome === "CORRECTION_LINKED") !== Boolean(previousCorrection) ||
      previous.toStatus !== (previousOutcome === "EXTERNAL_ACTION_PENDING" ? "UNDER_REVIEW" : "RESOLVED")) {
    throw new DisputeConflictError("This operation cannot be safely replayed due to unverified legacy outcome.");
  }

  if ((metadata.resolutionType && metadata.resolutionType !== previousOutcome) ||
      (metadata.correctionLedgerEntryId && metadata.correctionLedgerEntryId.toLowerCase() !== previousCorrection)) {
    throw new DisputeConflictError("This operation belongs to another case action.");
  }

  return {
    status: previous.toStatus,
    outcome: previousOutcome,
    correctionId: previousCorrection,
  };
}

export class DisputeService {
  constructor(private readonly storage: BookingDocumentStorage) {}

  private async targetPartner(targetType: DisputeTargetType, targetId: string): Promise<string> {
    const context = await disputeTarget(targetType, targetId);
    if (context) return context.partnerCompanyId;
    throw new DisputeNotFoundError();
  }

  async list(scopePartnerCompanyId: string | null, filterPartnerCompanyId: string | null = null) {
    return database.dispute.findMany({ where: {
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } :
        filterPartnerCompanyId ? { partnerCompanyId: filterPartnerCompanyId } : {}) },
    select: { id: true, bookingId: true, partnerCompanyId: true, targetType: true, targetId: true,
      subject: true, reason: true, status: true, createdAt: true, updatedAt: true, assignedTo: { select: { name: true } }, assignedToUserId: true,
      openedBy: { select: { name: true, role: true } }, partnerCompany: { select: { id: true, legalName: true, displayName: true, status: true, contactName: true, contactEmail: true, contactPhone: true, country: true, city: true, businessType: true } } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 200 });
  }

  async page(scopePartnerCompanyId: string | null, filterPartnerCompanyId: string | null,
    cursor: string | null, limit = 50, filter: Readonly<{ status?: string | undefined;
      targetType?: string | undefined; search?: string | undefined }> = {}) {
    const baseWhere = { ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } :
      filterPartnerCompanyId ? { partnerCompanyId: filterPartnerCompanyId } : {}) };
    const search = filter.search?.trim();
    const status = filter.status === "ACTIVE" ?
      { in: ["OPEN" as const, "UNDER_REVIEW" as const, "WAITING_FOR_PARTNER" as const] } :
      filter.status && filter.status !== "ALL" ? { in: [filter.status as
        "OPEN" | "UNDER_REVIEW" | "WAITING_FOR_PARTNER" | "RESOLVED" | "REJECTED"] } : undefined;
    const where = { ...baseWhere, ...(status ? { status } : {}),
      ...(filter.targetType && filter.targetType !== "ALL" ? { targetType: filter.targetType as
        "BOOKING" | "COLLECTION" | "PAYMENT" | "PAYOUT" | "ADJUSTMENT" | "STATEMENT" | "STATEMENT_LINE" } : {}),
      ...(search ? { OR: [
        { subject: { contains: search, mode: "insensitive" as const } },
        { reason: { contains: search, mode: "insensitive" as const } },
        { openedBy: { name: { contains: search, mode: "insensitive" as const } } }, { partnerCompany: { legalName: { contains: search, mode: "insensitive" as const } } }, { partnerCompany: { displayName: { contains: search, mode: "insensitive" as const } } },
        ...(/^[0-9a-fA-F-]{36}$/.test(search) ? [{ targetId: search }] : []),
      ] } : {}) };
    const [found, total, byStatus] = await Promise.all([
      database.dispute.findMany({ where,
        select: { id: true, bookingId: true, partnerCompanyId: true, targetType: true, targetId: true,
          subject: true, reason: true, status: true, createdAt: true, updatedAt: true,
          openedBy: { select: { name: true, role: true } }, partnerCompany: { select: { id: true, legalName: true, displayName: true, status: true, contactName: true, contactEmail: true, contactPhone: true, country: true, city: true, businessType: true } } },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
      database.dispute.count({ where }),
      database.dispute.groupBy({ by: ["status"], where: baseWhere, _count: { _all: true } }),
    ]);
    const items = found.slice(0, limit);
    return { items, total, byStatus: Object.fromEntries(byStatus.map((row) =>
      [row.status, row._count._all])),
      nextCursor: found.length > limit ? items[items.length - 1]?.id ?? null : null };
  }

  async detail(disputeId: string, scopePartnerCompanyId: string | null) {
    const dispute = await database.dispute.findFirst({ where: { id: disputeId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
    include: { assignedTo: { select: { name: true } }, openedBy: { select: { name: true, role: true } }, partnerCompany: { select: { id: true, legalName: true, displayName: true, status: true, contactName: true, contactEmail: true, contactPhone: true, country: true, city: true, businessType: true } },
      events: { select: { id: true, action: true, fromStatus: true, toStatus: true,
        note: true, createdAt: true, actor: { select: { name: true, role: true } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      attachments: { where: scopePartnerCompanyId ? { visibility: "SHARED" } : {},
        select: { id: true, originalFileName: true, mimeType: true, byteSize: true,
          visibility: true, createdAt: true, uploadedBy: { select: { name: true } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
    if (!dispute) throw new DisputeNotFoundError();
    const context = await disputeTarget(dispute.targetType, dispute.targetId);
    const targetContext = context ? { ...context, path: scopePartnerCompanyId ? context.path.replace(/^\/wallets/, "/partner/wallet").replace(/^\/(bookings|finance|statements)(?=\?)/, "/partner/$1") : context.path } : null;
    return { ...dispute, targetContext };
  }

  async open(input: Readonly<{ targetType: DisputeTargetType; targetId: string;
    subject: string; reason: string; actorId: string; scopePartnerCompanyId: string | null; requestId?: string | undefined }>) {
    const subject = input.subject.trim();
    const reason = input.reason.trim();
    if (subject.length < 3 || subject.length > 200 || reason.length < 10 || reason.length > 2000) {
      throw new DisputeConflictError("Enter a subject and a clear reason of 10 to 2000 characters.");
    }
    const partnerCompanyId = await this.targetPartner(input.targetType, input.targetId);
    if (input.scopePartnerCompanyId && partnerCompanyId !== input.scopePartnerCompanyId) {
      throw new DisputeNotFoundError();
    }
    const requestHash = input.requestId ? financialRequestHash(input.requestId, [input.actorId, partnerCompanyId, input.targetType, input.targetId, subject, reason]) : null;
    try {
      return await database.$transaction(async (tx) => {
        if (input.requestId) { const previous = await tx.dispute.findUnique({ where: { openedByUserId_requestId: { openedByUserId: input.actorId, requestId: input.requestId } } }); if (previous) { if(previous.requestHash !== requestHash) throw new DisputeConflictError("This operation belongs to a different case request."); return previous; } }
        const active = await tx.dispute.findFirst({ where: { partnerCompanyId,
          targetType: input.targetType, targetId: input.targetId,
          status: { in: [...activeStatuses] } }, select: { id: true } });
        if (active) throw new DisputeConflictError("An active dispute already exists for this record.");
        const created = await tx.dispute.create({ data: { partnerCompanyId, requestId: input.requestId ?? null, requestHash,
          targetType: input.targetType, targetId: input.targetId, subject, reason,
          openedByUserId: input.actorId,
          events: { create: { action: "OPEN", toStatus: "OPEN", actorId: input.actorId } } },
        select: { id: true, bookingId: true, partnerCompanyId: true, targetType: true, targetId: true,
          subject: true, reason: true, status: true, createdAt: true } });

        // Database event trigger owns all lifecycle notifications.

        return created;
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        if(input.requestId) { const previous = await database.dispute.findUnique({ where: { openedByUserId_requestId: { openedByUserId: input.actorId, requestId: input.requestId } } }); if(previous?.requestHash === requestHash) return previous; }
        throw new DisputeConflictError("An active dispute already exists for this record.");
      }
      throw error;
    }
  }

  async transition(disputeId: string, scopePartnerCompanyId: string | null,
    action: DisputeAction, actorId: string, note: string, metadata: { requestId?: string | undefined; assignedToUserId?: string | null | undefined; correctionLedgerEntryId?: string | undefined; resolutionType?: DisputeResolutionType | undefined } = {}) {
    const trimmed = note.trim();
    if (trimmed.length < 10 || trimmed.length > 1800) {
      throw new DisputeConflictError("Explain the response or decision in 10 to 1800 characters.");
    }
    const allowed = scopePartnerCompanyId ? { RESPOND: ["WAITING_FOR_PARTNER"], ESCALATE: ["OPEN", "UNDER_REVIEW", "WAITING_FOR_PARTNER", "RESOLVED", "REJECTED"] } as const : {
      ASSIGN: ["OPEN", "UNDER_REVIEW", "WAITING_FOR_PARTNER"], ESCALATE: ["OPEN", "UNDER_REVIEW", "WAITING_FOR_PARTNER", "RESOLVED", "REJECTED"], REOPEN: ["RESOLVED", "REJECTED"], LINK_CORRECTION: ["OPEN", "UNDER_REVIEW", "WAITING_FOR_PARTNER", "RESOLVED", "REJECTED"],
      REVIEW: ["OPEN"], REQUEST_PARTNER: ["OPEN", "UNDER_REVIEW"],
      RESOLVE: ["OPEN", "UNDER_REVIEW"], REJECT: ["OPEN", "UNDER_REVIEW"],
    } as const;
    const from = (allowed as Partial<Record<DisputeAction, readonly string[]>>)[action];
    const requestHash = metadata.requestId ? financialRequestHash(metadata.requestId,[disputeId,actorId,action,trimmed,metadata.assignedToUserId ?? null,metadata.correctionLedgerEntryId ?? null,metadata.resolutionType ?? null]) : null;
    const legacyHash = metadata.requestId ? financialRequestHash(metadata.requestId,[disputeId,actorId,action,trimmed,metadata.assignedToUserId ?? null,metadata.correctionLedgerEntryId ?? null]) : null;
    try {
      return await database.$transaction(async (tx) => {
        await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))::text", "case-action:"+disputeId);
        const dispute = await tx.dispute.findFirst({ where: { id: disputeId,
          ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) } });
        if (!dispute) throw new DisputeNotFoundError();
        await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))::text", "case-target:" + dispute.partnerCompanyId + ":" + dispute.targetType + ":" + dispute.targetId);
        if (metadata.requestId) {
          const previous = await tx.disputeEvent.findUnique({
            where: { disputeId_actorId_requestId: { disputeId, actorId, requestId: metadata.requestId } }
          });
          if (previous) {
            const matchesCurrent = previous.requestHash === requestHash;
            const matchesLegacy = previous.requestHash === legacyHash;
            if (!matchesCurrent && !matchesLegacy) {
              throw new DisputeConflictError("This operation belongs to another case action.");
            }
            if (previous.action !== action) {
              throw new DisputeConflictError("This operation belongs to another case action.");
            }
            if (matchesLegacy && !matchesCurrent && (action === "RESOLVE" || previous.action === "RESOLVE")) {
              reconstructDisputeReplayDecision(previous, metadata);
            }
            return { id: dispute.id, status: previous.toStatus, updatedAt: previous.createdAt };
          }
        }
        if (!from?.includes(dispute.status)) throw new DisputeConflictError("This action is not available in the current dispute state.");
        if (action === "ASSIGN" && metadata.assignedToUserId) {
          const users = await permittedRecipients(tx, await tx.user.findMany({ where: { id: metadata.assignedToUserId, role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } }, select: { id: true } }), "disputes.resolve", dispute.bookingId);
          if (!users.length) throw new DisputeConflictError("Choose an active Admin with case resolution access.");
        }
        // DS-03 & DS-01: Resolution & Correction Validation
        let outcome: DisputeResolutionType | null = null;
        let linkedCorrectionId: string | null = null;

      if (action === "RESOLVE") {
        outcome = metadata.resolutionType ?? (metadata.correctionLedgerEntryId || dispute.correctionLedgerEntryId ? "CORRECTION_LINKED" : "NO_CORRECTION_NEEDED");
      }

      if (action === "LINK_CORRECTION" || (action === "RESOLVE" && outcome === "CORRECTION_LINKED")) {
        const targetCorrectionId = metadata.correctionLedgerEntryId ?? dispute.correctionLedgerEntryId;
        if (!targetCorrectionId) {
          throw new DisputeConflictError("Select an authorized ledger correction entry to resolve this case with a financial adjustment.");
        }
        await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))::text", "dispute-correction:" + targetCorrectionId);

        const correction = await tx.ledgerEntry.findFirst({
          where: {
            id: targetCorrectionId,
            partnerCompanyId: dispute.partnerCompanyId,
            type: { in: ["MANUAL_ADJUSTMENT", "REVERSAL", "FINANCE_RETURN_CREDIT"] }
          }
        });
        if (!correction) {
          throw new DisputeConflictError("Choose an authorized correction for this agency. Existing correction links cannot be replaced.");
        }
        if (dispute.correctionLedgerEntryId && dispute.correctionLedgerEntryId !== correction.id) {
          throw new DisputeConflictError("Choose an authorized correction for this agency. Existing correction links cannot be replaced.");
        }

        // DS-01 Single-Use Check: Entry must not be linked to another dispute
        const alreadyLinked = await tx.dispute.findFirst({
          where: {
            correctionLedgerEntryId: correction.id,
            id: { not: dispute.id }
          },
          select: { id: true, subject: true }
        });
        if (alreadyLinked) {
          throw new DisputeConflictError(`This ledger correction is already linked to another dispute (${alreadyLinked.id}). Choose an unlinked correction.`);
        }

        // DS-01 Booking Relevance Check
        if (dispute.bookingId && correction.bookingId && correction.bookingId !== dispute.bookingId) {
          throw new DisputeConflictError("The correction ledger entry belongs to a different booking than this dispute.");
        }

        // DS-01 Currency Relevance Check
        let expectedCurrency: string | null = null;
        if (dispute.targetType === "STATEMENT") {
          const stmt = await tx.partnerStatement.findUnique({
            where: { id: dispute.targetId },
            select: { currencyCode: true }
          });
          if (!stmt) throw new DisputeConflictError("The dispute target record is no longer available.");
          expectedCurrency = stmt.currencyCode;
        } else if (dispute.targetType === "STATEMENT_LINE") {
          const line = await tx.partnerStatementLine.findUnique({
            where: { id: dispute.targetId },
            include: { statement: { select: { currencyCode: true } } }
          });
          if (!line?.statement) throw new DisputeConflictError("The dispute target record is no longer available.");
          expectedCurrency = line.statement.currencyCode;
        } else if (dispute.bookingId) {
          const b = await tx.booking.findUnique({
            where: { id: dispute.bookingId },
            select: { settlementCurrencyCode: true }
          });
          if (!b) throw new DisputeConflictError("The dispute target record is no longer available.");
          expectedCurrency = b.settlementCurrencyCode;
        }
        if (expectedCurrency && correction.currencyCode.trim() !== expectedCurrency.trim()) {
          throw new DisputeConflictError(`The correction currency (${correction.currencyCode}) does not match required currency (${expectedCurrency}).`);
        }

        linkedCorrectionId = correction.id;
      }

      // DS-03 Status determination per Decision B17
      let toStatus: "OPEN" | "UNDER_REVIEW" | "WAITING_FOR_PARTNER" | "RESOLVED" | "REJECTED";
      if (action === "ASSIGN" || action === "ESCALATE" || action === "LINK_CORRECTION") {
        toStatus = dispute.status;
      } else if (action === "REOPEN") {
        // DS-02: Check for active dispute collision before reopening
        const activeCase = await tx.dispute.findFirst({
          where: {
            partnerCompanyId: dispute.partnerCompanyId,
            targetType: dispute.targetType,
            targetId: dispute.targetId,
            status: { in: [...activeStatuses] },
            id: { not: dispute.id }
          },
          select: { id: true, subject: true, status: true }
        });
        if (activeCase) {
          throw new DisputeConflictError(
            `An active dispute already exists for this record (${activeCase.id}: "${activeCase.subject}"). Resolve or close the active case before reopening an earlier case.`
          );
        }
        toStatus = "OPEN";
      } else if (action === "REVIEW") {
        toStatus = "UNDER_REVIEW";
      } else if (action === "REQUEST_PARTNER") {
        toStatus = "WAITING_FOR_PARTNER";
      } else if (action === "RESPOND") {
        toStatus = "OPEN";
      } else if (action === "REJECT") {
        toStatus = "REJECTED";
      } else if (action === "RESOLVE") {
        if (outcome === "EXTERNAL_ACTION_PENDING") {
          toStatus = "UNDER_REVIEW"; // Remains open and under review
        } else {
          toStatus = "RESOLVED";
        }
      } else {
        toStatus = "UNDER_REVIEW";
      }

      const changed = await tx.dispute.updateMany({
        where: { id: disputeId, status: dispute.status },
        data: {
          status: toStatus,
          ...(action === "ASSIGN" ? { assignedToUserId: metadata.assignedToUserId ?? null } : {}),
          ...(linkedCorrectionId ? { correctionLedgerEntryId: linkedCorrectionId } : {})
        }
      });
      if (changed.count !== 1) throw new DisputeConflictError("The dispute changed; reload before responding.");

      // DS-03 Structured Audit Event Note
      let eventNote = trimmed;
      if (action === "ASSIGN") {
        eventNote = `${trimmed} [Assignee: ${metadata.assignedToUserId ?? "unassigned"}]`;
      } else if (action === "LINK_CORRECTION") {
        eventNote = `${trimmed} [Correction: ${linkedCorrectionId}]`;
      } else if (action === "RESOLVE") {
        if (outcome === "EXTERNAL_ACTION_PENDING") {
          eventNote = `[Outcome: EXTERNAL_ACTION_PENDING] ${trimmed}`;
        } else if (outcome === "CORRECTION_LINKED") {
          eventNote = `[Outcome: CORRECTION_LINKED · Correction: ${linkedCorrectionId}] ${trimmed}`;
        } else {
          eventNote = `[Outcome: NO_CORRECTION_NEEDED] ${trimmed}`;
        }
      }

      await tx.disputeEvent.create({
        data: {
          disputeId,
          action,
          requestId: metadata.requestId ?? null,
          requestHash,
          fromStatus: dispute.status,
          toStatus,
          actorId,
          note: eventNote
        }
      });

      // Database event trigger owns all lifecycle notifications.

      return tx.dispute.findUniqueOrThrow({ where: { id: disputeId },
        select: { id: true, status: true, updatedAt: true } });
    });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw new DisputeConflictError("An active dispute already exists for this record. Resolve or close the active case before reopening an earlier case.");
      }
      throw error;
    }
  }

  async uploadAttachment(input: Readonly<{ disputeId: string; scopePartnerCompanyId: string | null;
    visibility: "SHARED" | "INTERNAL"; fileName: string; uploadRequestId?: string | undefined;
    declaredMimeType: string; bytes: Buffer; actorId: string }>) {
    if (input.scopePartnerCompanyId && input.visibility !== "SHARED") throw new DisputeConflictError("Partner attachments must be shared.");
    await this.detail(input.disputeId, input.scopePartnerCompanyId);
    const mimeType = identifyDocumentMimeType(input.bytes);
    if (!mimeType || mimeType !== input.declaredMimeType || input.bytes.length < 1 || input.bytes.length > MAX_ATTACHMENT_BYTES)
      throw new DisputeConflictError("Upload a PDF, JPEG, PNG, or WebP attachment up to 5 MB.");
    if (!await isReadableUpload(input.bytes, mimeType)) throw new DisputeConflictError("The attachment image is damaged or exceeds the supported image dimensions.");
    const fileName = cleanName(input.fileName), requestId = input.uploadRequestId ?? randomUUID();
    const hash = createHash("sha256").update(JSON.stringify([input.disputeId, input.actorId, input.visibility, fileName, mimeType])).update(input.bytes).digest("hex");
    let storedKey: string | null = null;
    try {
      return await database.$transaction(async tx => {
        await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))::text", "case-upload:" + input.disputeId + ":" + requestId);
        const previous = await tx.disputeAttachment.findFirst({ where: { disputeId: input.disputeId, uploadedByUserId: input.actorId, uploadRequestId: requestId } });
        if (previous) {
          if (previous.requestHash !== hash) throw new DisputeConflictError("This upload operation belongs to different evidence.");
          return previous;
        }
        const active = await tx.dispute.updateMany({ where: { id: input.disputeId, status: { in: [...activeStatuses] },
          ...(input.scopePartnerCompanyId ? { partnerCompanyId: input.scopePartnerCompanyId } : {}) }, data: { updatedAt: new Date() } });
        if (active.count !== 1) throw new DisputeConflictError("Attachments can be added only while the dispute is open.");
        const key = randomUUID() + ".blob";
        await this.storage.put(key, input.bytes, { partnerCompanyId: (await tx.dispute.findUniqueOrThrow({ where: { id: input.disputeId }, select: { partnerCompanyId: true } })).partnerCompanyId });
        storedKey = key;
        return tx.disputeAttachment.create({ data: { disputeId: input.disputeId, uploadRequestId: requestId, requestHash: hash,
          visibility: input.visibility, originalFileName: fileName, mimeType, byteSize: input.bytes.length,
          storageKey: storedKey, uploadedByUserId: input.actorId },
          select: { id: true, visibility: true, originalFileName: true, mimeType: true, byteSize: true, createdAt: true } });
      }, { timeout: 30000 });
    } catch (error) { if (storedKey) await this.storage.remove(storedKey); throw error; }
  }

  async downloadAttachment(disputeId: string, attachmentId: string, scopePartnerCompanyId: string | null) {
    const attachment = await database.disputeAttachment.findFirst({ where: { id: attachmentId,
      disputeId, ...(scopePartnerCompanyId ? { visibility: "SHARED",
        dispute: { partnerCompanyId: scopePartnerCompanyId } } : {}) } });
    if (!attachment) throw new DisputeNotFoundError();
    return { attachment, bytes: await this.storage.get(attachment.storageKey) };
  }
}
