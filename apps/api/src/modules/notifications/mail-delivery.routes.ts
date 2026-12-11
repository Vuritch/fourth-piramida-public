import crypto from "node:crypto";
import { Router } from "express";
import * as z from "zod";
import type { AccessContext } from "@fourth-piramida/access";
import { requireRole, type RequestSession } from "../../authorization.js";
import { database } from "../../database.js";
import { openData } from "../../sealed-data.js";
import { env } from "../../env.js";
import { deliverQueuedMail, triggerOutboundMailDelivery, mailDeliveryConfigured, sendTransactionalEmail, prepareQueuedMail, isSecurityEmail, emailBusinessCategory, type EmailClassification, type EmailBusinessCategory } from "../../mail.js";
import { renderBrandedEmailHtml } from "./email-template.js";
import { renderSyntheticVoucherPdfBytes } from "../documents/document-pdf.service.js";
import { NotificationService, notificationCategories } from "./notification.service.js";

const notificationService = new NotificationService();

export function isMailPlatformOwner(session?: RequestSession | null, access?: AccessContext | null): boolean {
  return session?.user?.role === "PLATFORM_ADMIN" || Boolean(access?.owner && access.workspace === "PLATFORM");
}

export function analyzeMailSensitivity(envelope: {
  subject?: string | null | undefined;
  body?: string | null | undefined;
  html?: string | null | undefined;
  category?: string | null | undefined;
  attachments?: Array<{ filename: string; contentType?: string; content?: string; available?: boolean }> | null | undefined;
}) {
  const attachments = envelope.attachments ?? [];
  const hasAttachments = attachments.length > 0;
  const text = `${envelope.subject ?? ""} ${envelope.body ?? ""}`.toLowerCase();
  const hasVoucher = text.includes("voucher");
  const containsGuestData = hasAttachments || hasVoucher || text.includes("passport") || text.includes("passenger") || (text.includes("booking") && text.includes("pickup"));
  return {
    containsGuestData,
    hasAttachments,
    attachmentCount: attachments.length,
    hasVoucher,
    requiresOwnerForExternalForward: containsGuestData,
  };
}

export function createMailDeliveryRoutes(triggerDelivery: () => unknown = triggerOutboundMailDelivery) {
const mailDeliveryRoutes = Router();
mailDeliveryRoutes.use(requireRole("PLATFORM_ADMIN"));

mailDeliveryRoutes.get("/status", async (_request, response, next) => {
  try {
    const host = env.SMTP_HOST ?? null;
    const from = env.SMTP_FROM ?? null;
    const port = env.SMTP_PORT ? Number(env.SMTP_PORT) : 587;
    const secure = env.SMTP_SECURE === "true";
    const configured = mailDeliveryConfigured();
    const jobs = await database.operationalJobState.findMany({
      where: { name: "smtp_outbox" },
    });
    response.json({
      data: {
        configured,
        host,
        from,
        port,
        secure,
        testScenariosEnabled: env.ENABLE_MAIL_TEST_SCENARIOS,
        workerJob: jobs[0] ?? null,
      },
    });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.get("/jobs", async (_request, response, next) => {
  try { response.json({ data: await database.operationalJobState.findMany({ orderBy: { name: "asc" } }) }); }
  catch (error) { next(error); }
});

mailDeliveryRoutes.get("/preferences", async (_request, response, next) => {
  try {
    const session = response.locals["authSession"] as NonNullable<RequestSession>;
    const prefs = await notificationService.emailPreferences(session.user.id);
    response.json({ data: prefs });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.put("/preferences/:category", async (request, response, next) => {
  try {
    const category = z.enum(notificationCategories).safeParse(request.params["category"]);
    const body = z.object({ enabled: z.boolean() }).strict().safeParse(request.body);
    if (!category.success || !body.success) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid category or preference body." });
      return;
    }
    const session = response.locals["authSession"] as NonNullable<RequestSession>;
    const result = await notificationService.setEmailPreference(session.user.id, category.data, body.data.enabled);
    response.json({ data: result });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.get("/:id/preview", async (request, response, next) => {
  const id = request.params["id"];
  if (!id) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const row = await database.outboundMail.findUnique({ where: { id } });
    if (!row) { response.status(404).json({ error: "MAIL_NOT_FOUND" }); return; }
    response.setHeader("Cache-Control", "no-store, private");
    if (row.envelope) {
      type DecryptedPayload = {
        to?: string;
        subject?: string;
        body?: string;
        html?: string;
        classification?: EmailClassification;
        businessCategory?: string;
        badge?: string;
        attachments?: Array<{ filename: string; contentType?: string; content?: string }>;
      };
      const envelope = JSON.parse(openData(row.envelope, "mail-outbox")) as DecryptedPayload;
      const isSecurity = isSecurityEmail(envelope);
      const attachments = Array.isArray(envelope.attachments) ? envelope.attachments.map((item) => ({
        filename: item.filename,
        contentType: item.contentType ?? "application/octet-stream",
        available: typeof item.content === "string" && item.content.length > 0,
      })) : [];
      const originalRecipient = envelope.to ?? null;
      const sensitivity = analyzeMailSensitivity({
        subject: envelope.subject,
        body: envelope.body,
        html: envelope.html,
        attachments,
        category: emailBusinessCategory({ ...envelope, classification: isSecurity ? "SECURITY" : "OPERATIONAL" }) ?? undefined,
      });
      response.json({
        data: {
          id: row.id,
          status: row.status,
          attempts: row.attempts,
          createdAt: row.createdAt,
          sentAt: row.sentAt,
          lastError: row.lastError,
          purged: false,
          to: originalRecipient,
          originalRecipient,
          sensitivity,
          subject: envelope.subject ?? null,
          classification: isSecurity ? "SECURITY" : "OPERATIONAL",
          category: emailBusinessCategory({ ...envelope, classification: isSecurity ? "SECURITY" : "OPERATIONAL" }),
          body: isSecurity ? "[REDACTED - SECURITY MESSAGE]" : (envelope.body ?? null),
          html: isSecurity ? null : (envelope.html ?? null),
          attachments,
          attachmentsAvailable: attachments.some((item) => item.available),
        },
      });
      return;
    }

    const audit = await database.administrativeAuditEvent.findFirst({
      where: { entityType: "OUTBOUND_MAIL", entityId: id, action: "EMAIL_SENT" },
      orderBy: { createdAt: "desc" },
    });
    if (audit?.detail) {
      try {
        const auditData = JSON.parse(audit.detail) as {
          to?: string;
          subject?: string;
          body?: string;
          html?: string;
          classification?: EmailClassification;
          businessCategory?: string;
          redacted?: boolean;
          attachments?: Array<{ filename: string; contentType?: string }>;
        };
        const isSecurity = auditData.classification === "SECURITY" || auditData.redacted || isSecurityEmail(auditData);
        const attachments = Array.isArray(auditData.attachments) ? auditData.attachments.map((item) => ({
          filename: item.filename,
          contentType: item.contentType ?? "application/octet-stream",
          available: false,
        })) : [];
        const originalRecipient = auditData.to ?? null;
        const sensitivity = analyzeMailSensitivity({
          subject: auditData.subject,
          body: auditData.body,
          html: auditData.html,
          attachments,
          category: emailBusinessCategory({ ...auditData, classification: isSecurity ? "SECURITY" : "OPERATIONAL" }) ?? undefined,
        });
        response.json({
          data: {
            id: row.id,
            status: row.status,
            attempts: row.attempts,
            createdAt: row.createdAt,
            sentAt: row.sentAt,
            lastError: row.lastError,
            purged: false,
            to: originalRecipient,
            originalRecipient,
            sensitivity,
            subject: auditData.subject ?? null,
            classification: isSecurity ? "SECURITY" : "OPERATIONAL",
            category: emailBusinessCategory({ ...auditData, classification: isSecurity ? "SECURITY" : "OPERATIONAL" }),
            body: isSecurity ? "[REDACTED - SECURITY MESSAGE]" : (auditData.body ?? null),
            html: isSecurity ? null : (auditData.html ?? (auditData.subject && auditData.body ? renderBrandedEmailHtml({ subject: auditData.subject, body: auditData.body }) : null)),
            attachments,
            attachmentsAvailable: false,
          },
        });
        return;
      } catch {}
    }

    // Honest representation for purged rows with no audit reconstruction available (MAIL-02)
    response.json({
      data: {
        id: row.id,
        status: row.status,
        attempts: row.attempts,
        createdAt: row.createdAt,
        sentAt: row.sentAt,
        lastError: row.lastError,
        purged: true,
        to: null,
        originalRecipient: null,
        sensitivity: { containsGuestData: false, hasAttachments: false, attachmentCount: 0, hasVoucher: false, requiresOwnerForExternalForward: false },
        subject: null,
        classification: "OPERATIONAL",
        category: null,
        body: null,
        html: null,
        attachments: [],
        attachmentsAvailable: false,
      },
    });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.post("/:id/retry", async (request, response, next) => {
  const id = request.params["id"];
  if (!id) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const mail = await database.outboundMail.findUnique({ where: { id } });
    if (!mail) { response.status(404).json({ error: "MAIL_NOT_FOUND" }); return; }
    
    // Check status === "SENT" first before envelope check (P2-08)
    if (mail.status === "SENT") {
      response.status(409).json({ error: "ALREADY_SENT", message: "Cannot retry an email that has already been delivered." });
      return;
    }
    if (!mail.envelope) {
      response.status(400).json({ error: "PAYLOAD_PURGED", message: "Cannot retry email whose payload was already purged." });
      return;
    }
    if (mail.status === "PENDING") {
      response.status(409).json({ error: "ALREADY_QUEUED", message: "This email is already queued for delivery." });
      return;
    }
    if (mail.status === "SENDING" && mail.leaseUntil && mail.leaseUntil.getTime() > Date.now()) {
      response.status(409).json({ error: "DELIVERY_IN_PROGRESS", message: "Cannot retry an email that is actively being delivered." });
      return;
    }

    // Fail closed if envelope cannot be decrypted or parsed (P2-07)
    type EnvelopePayload = {
      subject?: string;
      body?: string;
      html?: string;
      classification?: EmailClassification;
      securityExpiresAt?: string;
    };
    let payload: EnvelopePayload;
    try {
      payload = JSON.parse(openData(mail.envelope, "mail-outbox")) as EnvelopePayload;
    } catch {
      response.status(422).json({
        error: "ENVELOPE_CORRUPT",
        message: "The encrypted email payload cannot be decrypted or parsed.",
      });
      return;
    }

    // Check for stale security links based on authoritative expiry (P2-05, P2-06)
    const isSecurity = isSecurityEmail(payload);
    if (isSecurity) {
      const secExpiry = payload.securityExpiresAt ? new Date(payload.securityExpiresAt) : mail.expiresAt;
      if (secExpiry && secExpiry.getTime() <= Date.now()) {
        response.status(400).json({
          error: "SECURITY_TOKEN_STALE",
          message: "Cannot retry a security email with an expired or stale authentication token. Please initiate a fresh authentication flow to issue a new link.",
        });
        return;
      }
    }

    // Atomic compare-and-set and transactional audit event (P2-01, P2-02, P2-03, P2-04, P2-05)
    const authSession = response.locals["authSession"] as RequestSession | undefined;
    const newExpiresAt = isSecurity ? mail.expiresAt : new Date(Date.now() + 24 * 60 * 60 * 1000);

    try {
      await database.$transaction(async (tx) => {
        const updated = await tx.outboundMail.updateMany({
          where: {
            id,
            envelope: { not: null },
            OR: [
              { status: "FAILED" },
              { status: "EXPIRED" },
              { status: "SENDING", leaseUntil: { lte: new Date() } },
            ],
          },
          data: {
            status: "PENDING",
            // Keep monotonic attempts: do not reset to 0 (P2-04)
            nextAttemptAt: new Date(),
            leaseUntil: null,
            expiresAt: newExpiresAt,
            lastError: null,
          },
        });

        if (updated.count === 0) {
          throw new Error("RETRY_CONFLICT");
        }

        await tx.administrativeAuditEvent.create({
          data: {
            actorId: authSession?.user?.id ?? null,
            category: "COMMUNICATIONS",
            entityType: "OUTBOUND_MAIL",
            entityId: id,
            action: "EMAIL_RETRIED",
            detail: JSON.stringify({
              mailId: id,
              previousStatus: mail.status,
              previousAttempts: mail.attempts,
              reason: (request.body as { reason?: string } | undefined)?.reason ?? "Administrative retry request",
            }),
          },
        });
      });
    } catch (txError) {
      if (txError instanceof Error && txError.message === "RETRY_CONFLICT") {
        const fresh = await database.outboundMail.findUnique({ where: { id } });
        if (fresh?.status === "SENT") {
          response.status(409).json({ error: "ALREADY_SENT", message: "Cannot retry an email that has already been delivered." });
          return;
        }
        if (fresh?.status === "PENDING") {
          response.status(409).json({ error: "ALREADY_QUEUED", message: "This email is already queued for delivery." });
          return;
        }
        if (fresh?.status === "SENDING" && fresh.leaseUntil && fresh.leaseUntil.getTime() > Date.now()) {
          response.status(409).json({ error: "DELIVERY_IN_PROGRESS", message: "Cannot retry an email that is actively being delivered." });
          return;
        }
        response.status(409).json({ error: "RETRY_CONFLICT", message: "The email status changed during the retry operation." });
        return;
      }
      throw txError;
    }

    // Trigger single-flight background worker (P2-10)
    void triggerDelivery();

    response.json({
      data: {
        id,
        success: true,
        status: "QUEUED",
        message: "Email re-queued for delivery.",
      },
    });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.post("/:id/resend", async (request, response, next) => {
  const id = request.params["id"];
  const schema = z.object({ reason: z.string().trim().max(500).optional() });
  const parsed = schema.safeParse(request.body ?? {});
  if (!parsed.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid resend parameters." });
    return;
  }
  try {
    const row = await database.outboundMail.findUnique({ where: { id } });
    if (!row) { response.status(404).json({ error: "MAIL_NOT_FOUND" }); return; }

    let originalRecipient: string | null = null;
    let subject = "";
    let body = "";
    let html: string | undefined;
    let isSecurity = false;
    type RawAttachment = { filename: string; content: string; contentType?: string };
    let attachments: RawAttachment[] | undefined;
    let forwardCategory: EmailBusinessCategory = "OPERATIONS";

    if (row.envelope) {
      const envData = JSON.parse(openData(row.envelope, "mail-outbox")) as {
        to?: string;
        subject: string;
        body: string;
        html?: string;
        classification?: EmailClassification;
        businessCategory?: string;
        badge?: string;
        attachments?: RawAttachment[];
      };
      originalRecipient = envData.to ?? null;
      if (isSecurityEmail(envData)) isSecurity = true;
      subject = envData.subject;
      body = envData.body;
      html = envData.html;
      attachments = envData.attachments;
      forwardCategory = emailBusinessCategory(envData) ?? "OPERATIONS";
    } else {
      const audit = await database.administrativeAuditEvent.findFirst({
        where: { entityType: "OUTBOUND_MAIL", entityId: id, action: "EMAIL_SENT" },
        orderBy: { createdAt: "desc" },
      });
      if (audit?.detail) {
        try {
          const auditData = JSON.parse(audit.detail) as {
            to?: string;
            subject: string;
            body: string;
            html?: string;
            classification?: EmailClassification;
            businessCategory?: string;
            redacted?: boolean;
            attachments?: RawAttachment[];
          };
          originalRecipient = auditData.to ?? null;
          if (auditData.classification === "SECURITY" || auditData.redacted || isSecurityEmail(auditData)) {
            isSecurity = true;
          }
          subject = auditData.subject;
          body = auditData.body;
          html = auditData.html ?? (auditData.subject && auditData.body ? renderBrandedEmailHtml({ subject: auditData.subject, body: auditData.body }) : undefined);
          attachments = auditData.attachments;
          forwardCategory = emailBusinessCategory(auditData) ?? "OPERATIONS";
        } catch {}
      }
    }

    if (!originalRecipient) {
      response.status(400).json({ error: "ORIGINAL_RECIPIENT_UNAVAILABLE", message: "Original recipient address is not available for resending." });
      return;
    }
    if (!subject || !body) {
      response.status(400).json({ error: "PAYLOAD_UNAVAILABLE", message: "Message content is not available for resending." });
      return;
    }

    if (isSecurity || isSecurityEmail({ subject, body, html })) {
      response.status(403).json({
        error: "SECURITY_EMAIL_FORWARDING_PROHIBITED",
        message: "Forwarding or resending of account-security emails (passwords, verification, invitations) is disabled. Initiate a fresh account flow to issue a new link.",
      });
      return;
    }

    const forwardAttachments = attachments?.filter(
      (att) => typeof att.content === "string" && att.content.length > 0
    );
    const preparedForward = prepareQueuedMail(originalRecipient, subject, body, undefined, html, forwardAttachments, { businessCategory: forwardCategory });

    const authSession = response.locals["authSession"] as RequestSession | undefined;
    const created = await database.$transaction(async (tx) => {
      const newMail = await tx.outboundMail.create({
        data: preparedForward,
      });
      await tx.administrativeAuditEvent.create({
        data: {
          actorId: authSession?.user?.id ?? null,
          category: "COMMUNICATIONS",
          entityType: "OUTBOUND_MAIL",
          entityId: newMail.id,
          action: "EMAIL_RESENT_TO_ORIGINAL_RECIPIENT",
          detail: JSON.stringify({
            originalMailId: id,
            newMailId: newMail.id,
            originalRecipient,
            forwardedTo: originalRecipient,
            reason: parsed.data?.reason ?? "Administrative resend to original recipient",
            isExternalForward: false,
            subject,
            attachmentsIncluded: Boolean(forwardAttachments && forwardAttachments.length > 0),
          }),
        },
      });
      return newMail;
    });

    void triggerDelivery();

    response.json({
      data: {
        originalMailId: id,
        newMailId: created.id,
        success: true,
        status: "QUEUED",
        originalRecipient,
        message: `Email queued for resending to original recipient (${originalRecipient}).`,
      },
    });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.post("/:id/forward", async (request, response, next) => {
  const id = request.params["id"];
  const schema = z.object({ to: z.string().email(), reason: z.string().trim().max(500).optional() });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "A valid recipient email address is required." });
    return;
  }
  try {
    const row = await database.outboundMail.findUnique({ where: { id } });
    if (!row) { response.status(404).json({ error: "MAIL_NOT_FOUND" }); return; }
    const to = parsed.data.to;
    let originalRecipient: string | null = null;
    let subject = "";
    let body = "";
    let html: string | undefined;
    let isSecurity = false;
    type RawAttachment = { filename: string; content: string; contentType?: string };
    let attachments: RawAttachment[] | undefined;
    let forwardCategory: EmailBusinessCategory = "OPERATIONS";
    if (row.envelope) {
      const envData = JSON.parse(openData(row.envelope, "mail-outbox")) as {
        to?: string;
        subject: string;
        body: string;
        html?: string;
        classification?: EmailClassification;
        businessCategory?: string;
        badge?: string;
        attachments?: RawAttachment[];
      };
      originalRecipient = envData.to ?? null;
      if (isSecurityEmail(envData)) isSecurity = true;
      subject = envData.subject;
      body = envData.body;
      html = envData.html;
      attachments = envData.attachments;
      forwardCategory = emailBusinessCategory(envData) ?? "OPERATIONS";
    } else {
      const audit = await database.administrativeAuditEvent.findFirst({
        where: { entityType: "OUTBOUND_MAIL", entityId: id, action: "EMAIL_SENT" },
        orderBy: { createdAt: "desc" },
      });
      if (audit?.detail) {
        try {
          const auditData = JSON.parse(audit.detail) as {
            to?: string;
            subject: string;
            body: string;
            html?: string;
            classification?: EmailClassification;
            businessCategory?: string;
            redacted?: boolean;
            attachments?: RawAttachment[];
          };
          originalRecipient = auditData.to ?? null;
          if (auditData.classification === "SECURITY" || auditData.redacted || isSecurityEmail(auditData)) {
            isSecurity = true;
          }
          subject = auditData.subject;
          body = auditData.body;
          html = auditData.html ?? (auditData.subject && auditData.body ? renderBrandedEmailHtml({ subject: auditData.subject, body: auditData.body }) : undefined);
          attachments = auditData.attachments;
          forwardCategory = emailBusinessCategory(auditData) ?? "OPERATIONS";
        } catch {}
      }
      if (!subject || !body) {
        response.status(400).json({ error: "PAYLOAD_UNAVAILABLE", message: "Message content is not available for forwarding." });
        return;
      }
    }

    if (isSecurity || isSecurityEmail({ subject, body, html })) {
      response.status(403).json({
        error: "SECURITY_EMAIL_FORWARDING_PROHIBITED",
        message: "Forwarding of account-security emails (passwords, verification, invitations) is disabled. Initiate a fresh account flow to issue a new link.",
      });
      return;
    }

    const isResendToOriginal = originalRecipient !== null && to.toLowerCase().trim() === originalRecipient.toLowerCase().trim();

    // Decision B21: External forwarding of operational mail containing vouchers or guest data
    // is strictly restricted to Platform Owner with mandatory reason.
    const authSession = response.locals["authSession"] as RequestSession | undefined;
    const access = response.locals["accessContext"] as AccessContext | undefined;
    const isPlatformOwner = isMailPlatformOwner(authSession, access);

    if (!isResendToOriginal) {
      if (!isPlatformOwner) {
        response.status(403).json({
          error: "OWNER_REQUIRED",
          message: "External email forwarding is restricted to Platform Owners to protect traveler privacy and operational documents (Decision B21). Staff members may only resend to the original verified recipient.",
        });
        return;
      }

      const reason = (parsed.data.reason ?? "").trim();
      if (reason.length < 10) {
        response.status(400).json({
          error: "VALIDATION_ERROR",
          message: "A documented business reason (at least 10 characters) is required to authorize external forwarding of operational communications (Decision B21).",
        });
        return;
      }
    }

    const sensitivityInfo = analyzeMailSensitivity({
      subject,
      body,
      html,
      attachments,
      category: forwardCategory,
    });

    const forwardAttachments = attachments?.filter(
      (att) => typeof att.content === "string" && att.content.length > 0
    );
    const preparedForward = prepareQueuedMail(to, subject, body, undefined, html, forwardAttachments, { businessCategory: forwardCategory });

    const created = await database.$transaction(async (tx) => {
      const newMail = await tx.outboundMail.create({
        data: preparedForward,
      });
      await tx.administrativeAuditEvent.create({
        data: {
          actorId: authSession?.user?.id ?? null,
          category: "COMMUNICATIONS",
          entityType: "OUTBOUND_MAIL",
          entityId: newMail.id,
          action: isResendToOriginal ? "EMAIL_RESENT_TO_ORIGINAL_RECIPIENT" : "OPERATIONAL_EMAIL_EXTERNALLY_FORWARDED",
          detail: JSON.stringify({
            originalMailId: id,
            newMailId: newMail.id,
            originalRecipient,
            forwardedTo: to,
            isExternalForward: !isResendToOriginal,
            reason: parsed.data.reason ?? (isResendToOriginal ? "Administrative resend to original recipient" : null),
            subject,
            sensitivity: sensitivityInfo,
            attachmentsIncluded: Boolean(forwardAttachments && forwardAttachments.length > 0),
          }),
        },
      });
      return newMail;
    });

    void triggerDelivery();

    response.json({
      data: {
        originalMailId: id,
        newMailId: created.id,
        success: true,
        status: "QUEUED",
        isExternalForward: !isResendToOriginal,
        originalRecipient,
        message: isResendToOriginal ? `Email re-queued for delivery to original recipient (${to}).` : `Operational email forwarded to external recipient (${to}) by Platform Owner.`,
      },
    });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.post("/flush", async (_request, response, next) => {
  try {
    const authSession = response.locals["authSession"] as RequestSession | undefined;
    const operationId = crypto.randomUUID();
    await database.$transaction(async (tx) => {
      await tx.administrativeAuditEvent.create({
        data: {
          actorId: authSession?.user?.id ?? null,
          category: "COMMUNICATIONS",
          entityType: "OUTBOUND_MAIL_QUEUE",
          entityId: operationId,
          action: "QUEUE_FLUSHED",
          detail: JSON.stringify({
            operationId,
            triggeredAt: new Date().toISOString(),
          }),
        },
      });
    });

    void triggerDelivery();

    response.json({
      data: {
        operationId,
        success: true,
        status: "QUEUED",
        message: "Queue flush initiated. Outbound deliveries are processing in background.",
      },
    });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.post("/retry-all-failed", async (request, response, next) => {
  try {
    const rawCursor = typeof request.body?.cursor === "string" && request.body.cursor.trim() ? request.body.cursor.trim() : undefined;
    let cursor = rawCursor;
    let lastScannedId: string | null = null;
    let tableExhausted = false;
    const eligibleSecurityIds: string[] = [];
    const eligibleOperationalIds: string[] = [];
    let skippedSecurity = 0;
    let skippedInvalid = 0;
    let totalScanned = 0;

    const MAX_SCAN = 500;
    const BATCH_SIZE = 100;
    const MAX_ELIGIBLE = 100;

    while (totalScanned < MAX_SCAN && (eligibleOperationalIds.length + eligibleSecurityIds.length) < MAX_ELIGIBLE) {
      const batch = await database.outboundMail.findMany({
        where: {
          status: "FAILED",
          envelope: { not: null },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: { id: true, envelope: true, createdAt: true, expiresAt: true },
        take: BATCH_SIZE,
        orderBy: { id: "asc" },
      });

      if (batch.length === 0) {
        tableExhausted = true;
        break;
      }

      let hitLimitInBatch = false;
      for (const r of batch) {
        totalScanned++;
        cursor = r.id;
        lastScannedId = r.id;
        if (!r.envelope) {
          skippedInvalid++;
          continue;
        }
        type EnvelopePayload = {
          subject?: string;
          body?: string;
          html?: string;
          classification?: EmailClassification;
          securityExpiresAt?: string;
        };
        let payload: EnvelopePayload;
        try {
          payload = JSON.parse(openData(r.envelope, "mail-outbox")) as EnvelopePayload;
        } catch {
          skippedInvalid++;
          continue;
        }

        const isSecurity = payload.classification === "SECURITY" || isSecurityEmail(payload);
        if (isSecurity) {
          const secExpiry = payload.securityExpiresAt ? new Date(payload.securityExpiresAt) : r.expiresAt;
          if (!secExpiry || Number.isNaN(secExpiry.getTime()) || secExpiry.getTime() <= Date.now()) {
            skippedSecurity++;
            continue;
          }
          eligibleSecurityIds.push(r.id);
        } else {
          eligibleOperationalIds.push(r.id);
        }

        if ((eligibleOperationalIds.length + eligibleSecurityIds.length) >= MAX_ELIGIBLE || totalScanned >= MAX_SCAN) {
          hitLimitInBatch = true;
          break;
        }
      }

      if (hitLimitInBatch) {
        break;
      }

      if (batch.length < BATCH_SIZE) {
        tableExhausted = true;
        break;
      }
    }

    let nextCursor: string | null = null;
    if (!tableExhausted && lastScannedId) {
      const more = await database.outboundMail.findFirst({
        where: {
          status: "FAILED",
          envelope: { not: null },
          id: { gt: lastScannedId },
        },
        select: { id: true },
      });
      nextCursor = more ? lastScannedId : null;
    }

    const authSession = response.locals["authSession"] as RequestSession | undefined;
    const operationId = crypto.randomUUID();
    let updatedCount = 0;

    await database.$transaction(async (tx) => {
      // For operational messages: safe to extend queue retention by 24h
      if (eligibleOperationalIds.length > 0) {
        const updatedOp = await tx.outboundMail.updateMany({
          where: { id: { in: eligibleOperationalIds }, status: "FAILED", envelope: { not: null } },
          data: {
            status: "PENDING",
            nextAttemptAt: new Date(),
            leaseUntil: null,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            lastError: null,
          },
        });
        updatedCount += updatedOp.count;
      }

      // For security messages: NEVER extend expiresAt; preserve original token validity (R01, R02)
      if (eligibleSecurityIds.length > 0) {
        const updatedSec = await tx.outboundMail.updateMany({
          where: { id: { in: eligibleSecurityIds }, status: "FAILED", envelope: { not: null } },
          data: {
            status: "PENDING",
            nextAttemptAt: new Date(),
            leaseUntil: null,
            // expiresAt is intentionally NOT changed to preserve original token validity
            lastError: null,
          },
        });
        updatedCount += updatedSec.count;
      }

      await tx.administrativeAuditEvent.create({
        data: {
          actorId: authSession?.user?.id ?? null,
          category: "COMMUNICATIONS",
          entityType: "OUTBOUND_MAIL_QUEUE",
          entityId: operationId,
          action: "BULK_RETRY_FAILED",
          detail: JSON.stringify({
            operationId,
            totalFailedScanned: totalScanned,
            retriedCount: updatedCount,
            retriedOperationalCount: eligibleOperationalIds.length,
            retriedSecurityCount: eligibleSecurityIds.length,
            skippedSecurityCount: skippedSecurity,
            skippedInvalidCount: skippedInvalid,
            cursor: rawCursor ?? null,
            nextCursor,
          }),
        },
      });
    });

    void triggerDelivery();

    response.json({
      data: {
        operationId,
        count: updatedCount,
        skippedSecurity,
        skippedInvalid,
        nextCursor,
        status: "QUEUED",
        message: `Re-queued ${updatedCount} failed message(s).`,
      },
    });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.post("/clear-expired", async (_request, response, next) => {
  try {
    const authSession = response.locals["authSession"] as RequestSession | undefined;
    const operationId = crypto.randomUUID();
    let deletedCount = 0;
    await database.$transaction(async (tx) => {
      const deleted = await tx.outboundMail.deleteMany({
        where: { status: "EXPIRED" },
      });
      deletedCount = deleted.count;
      await tx.administrativeAuditEvent.create({
        data: {
          actorId: authSession?.user?.id ?? null,
          category: "COMMUNICATIONS",
          entityType: "OUTBOUND_MAIL_QUEUE",
          entityId: operationId,
          action: "QUEUE_EXPIRED_CLEARED",
          detail: JSON.stringify({
            operationId,
            deletedCount,
          }),
        },
      });
    });
    response.json({ data: { operationId, deleted: deletedCount } });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.get("/:id/attachment/:filename", async (request, response, next) => {
  const id = request.params["id"];
  const filename = request.params["filename"];
  if (!id || !filename) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const row = await database.outboundMail.findUnique({ where: { id } });
    if (!row) {
      response.status(404).json({ error: "MAIL_NOT_FOUND" });
      return;
    }
    if (!row.envelope) {
      response.status(410).json({
        error: "ATTACHMENT_PURGED",
        message: "Attachment content was purged after successful delivery and is no longer retained in storage.",
      });
      return;
    }
    const envData = JSON.parse(openData(row.envelope, "mail-outbox")) as {
      attachments?: Array<{ filename: string; content: string; encoding?: string; contentType?: string }>;
    };
    const att = envData.attachments?.find((a) => a.filename === filename);
    if (!att) {
      response.status(404).json({ error: "ATTACHMENT_NOT_FOUND" });
      return;
    }
    const buffer = att.encoding === "base64" ? Buffer.from(att.content, "base64") : Buffer.from(att.content);
    response.setHeader("Content-Type", att.contentType || "application/pdf");
    response.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(att.filename)}"`);
    response.send(buffer);
  } catch (error) { next(error); }
});

const mailTestScenarios = {
  custom: { subject: "SMTP delivery check", body: "This message checks outbound SMTP delivery from Fourth Piramida." },
  booking_confirmed: { subject: "Booking confirmation preview", body: "This preview checks the booking confirmation layout and its voucher attachment." },
  pickup_scheduled: { subject: "Pickup notification preview", body: "This preview checks the pickup notification layout. The example pickup time is 07:00 (Africa/Cairo)." },
  partner_invite: { subject: "Partner invitation preview", body: "This preview checks the partner invitation layout. It does not include an invitation link." },
  statement_issued: { subject: "Statement notification preview", body: "This preview checks the statement notification layout. The example balance is $3,850.00 USD." },
  password_reset: { subject: "Password reset preview", body: "This preview checks the password reset layout. It does not include a recovery link." },
};

mailDeliveryRoutes.post("/test-email", async (request, response, next) => {
  const schema = z.object({
    to: z.email(),
    subject: z.string().trim().min(1).max(193).optional(),
    scenario: z.enum(["custom", "booking_confirmed", "pickup_scheduled", "partner_invite", "statement_issued", "password_reset"]).default("custom"),
  });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "Check the test recipient, subject and scenario." });
    return;
  }

  const { scenario, to } = parsed.data;
  if (scenario !== "custom" && !env.ENABLE_MAIL_TEST_SCENARIOS) {
    response.status(403).json({ error: "MAIL_TEST_SCENARIO_DISABLED", message: "Test scenarios are disabled in this environment." });
    return;
  }

  try {
    const preview = mailTestScenarios[scenario];
    const subject = `[TEST] ${(parsed.data.subject ?? preview.subject).replace(/^\[TEST\]\s*/i, "")}`;
    const body = `TEST EMAIL — No booking, payment, invitation or account action was created.\n\n${preview.body}`;
    const badge = "TEST";
    const voucher = scenario === "booking_confirmed" ? await renderSyntheticVoucherPdfBytes("en") : null;
    const attachments = voucher ? [{
      filename: voucher.filename,
      content: Buffer.from(voucher.bytes).toString("base64"),
      encoding: "base64" as const,
      contentType: "application/pdf",
    }] : undefined;
    const html = renderBrandedEmailHtml({ subject, body, badge, hasAttachment: Boolean(attachments) });
    await sendTransactionalEmail(to, subject, body, html, attachments, { businessCategory: "SYSTEM", badge });
    deliverQueuedMail().catch((error) => {
      console.error("[MailDelivery] Background test email delivery error:", error);
    });
    response.json({ data: { success: true, message: "Test email queued for delivery." } });
  } catch (error) { next(error); }
});

mailDeliveryRoutes.get("/", async (request, response, next) => {
  const query = z.object({
    cursor: z.string().uuid().optional(),
    status: z.enum(["PENDING", "SENDING", "SENT", "FAILED", "EXPIRED"]).optional(),
  }).safeParse(request.query);
  if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const [rows, summary] = await Promise.all([
      database.outboundMail.findMany({
        where: { ...(query.data.status ? { status: query.data.status } : {}) },
        select: {
          id: true,
          status: true,
          attempts: true,
          createdAt: true,
          sentAt: true,
          nextAttemptAt: true,
          lastError: true,
          envelope: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 51,
        ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}),
      }),
      database.outboundMail.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);

    const nullIds = rows.filter((r) => !r.envelope).map((r) => r.id);
    const auditEvents = nullIds.length > 0
      ? await database.administrativeAuditEvent.findMany({
          where: { entityType: "OUTBOUND_MAIL", entityId: { in: nullIds }, action: "EMAIL_SENT" },
          orderBy: { createdAt: "desc" },
          select: { entityId: true, detail: true },
        })
      : [];

    type DecryptedBrief = {
      to?: string;
      subject?: string;
      classification?: string;
      businessCategory?: string;
      badge?: string;
      attachments?: unknown[];
    };

    const auditMap = new Map<string, DecryptedBrief>();
    for (const ev of auditEvents) {
      if (ev.entityId && ev.detail && !auditMap.has(ev.entityId)) {
        try {
          const d = JSON.parse(ev.detail) as DecryptedBrief;
          auditMap.set(ev.entityId, d);
        } catch {}
      }
    }

    const items = rows.slice(0, 50).map((row) => {
      let recipient: string | null = null;
      let subject: string | null = null;
      let category: string | null = null;
      let classification: string | null = null;
      let hasAttachments = false;
      let hasPayload = false;
      if (row.envelope) {
        try {
          const data = JSON.parse(openData(row.envelope, "mail-outbox")) as DecryptedBrief;
          recipient = data.to ?? null;
          subject = data.subject ?? null;
          classification = isSecurityEmail(data) ? "SECURITY" : "OPERATIONAL";
          category = emailBusinessCategory({ ...data, classification });
          hasAttachments = Boolean(data.attachments && data.attachments.length > 0);
          hasPayload = true;
        } catch {}
      } else if (auditMap.has(row.id)) {
        const auditInfo = auditMap.get(row.id)!;
        recipient = auditInfo.to ?? null;
        subject = auditInfo.subject ?? null;
        classification = isSecurityEmail(auditInfo) ? "SECURITY" : "OPERATIONAL";
        category = emailBusinessCategory({ ...auditInfo, classification });
        hasAttachments = Boolean(auditInfo.attachments && auditInfo.attachments.length > 0);
        hasPayload = true;
      }
      return {
        id: row.id,
        status: row.status,
        attempts: row.attempts,
        createdAt: row.createdAt,
        sentAt: row.sentAt,
        nextAttemptAt: row.nextAttemptAt,
        lastError: row.lastError,
        recipient,
        subject,
        category,
        classification,
        hasAttachments,
        attachmentsAvailable: Boolean(row.envelope && hasAttachments),
        hasPayload,
      };
    });

    response.json({
      data: {
        items,
        nextCursor: rows.length > 50 ? rows[49]?.id : null,
        summary: Object.fromEntries(summary.map((item) => [item.status, item._count._all])),
      },
    });
  } catch (error) { next(error); }
});
return mailDeliveryRoutes;
}

export const mailDeliveryRoutes = createMailDeliveryRoutes();
