import nodemailer from "nodemailer";
import { assertDatabaseJobOwnership } from "@fourth-piramida/database";

// Mailpit & SMTP transactional mail transport
import { env } from "./env.js";
import { database, databaseSchemaSql } from "./database.js";
import { assertEncryptionConfigured, openData, sealData } from "./sealed-data.js";
import { serviceState } from "./service-state.js";
import { renderBrandedEmailHtml } from "./modules/notifications/email-template.js";

function mailSettings() {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null;
  const port = Number(env.SMTP_PORT ?? "587");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid TCP port.");
  }
  if (env.SMTP_SECURE && !["true", "false"].includes(env.SMTP_SECURE)) {
    throw new Error("SMTP_SECURE must be true or false.");
  }
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) {
    throw new Error("SMTP_USER and SMTP_PASSWORD must be configured together.");
  }
  return {
    host: env.SMTP_HOST,
    port,
    secure: env.SMTP_SECURE === "true",
    from: env.SMTP_FROM,
    ...(env.SMTP_USER && env.SMTP_PASSWORD ? {
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
    } : {}),
  };
}

const settings = mailSettings();
const transport = settings ? nodemailer.createTransport({
  host: settings.host,
  port: settings.port,
  secure: settings.secure,
  requireTLS: env.SMTP_REQUIRE_TLS === "true",
  ...(settings.auth ? { auth: settings.auth } : {}),
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 15000,
}) : null;

export function mailDeliveryConfigured(): boolean { return transport !== null; }

export function requireProductionMailDelivery(): void {
  assertEncryptionConfigured();
  if (process.env["NODE_ENV"] === "production" && !transport) {
    throw new Error("Production authentication requires SMTP_HOST and SMTP_FROM.");
  }
}

export type MailAttachment = Readonly<{
  filename: string;
  content: string;
  encoding?: "base64" | "utf-8" | undefined;
  contentType?: string | undefined;
}>;

export type EmailClassification = "SECURITY" | "OPERATIONAL";
export type EmailBusinessCategory = "SECURITY" | "VOUCHER" | "PICKUP" | "BOOKING" | "FINANCE" | "PARTNER" | "OPERATIONS" | "SYSTEM";

export function emailBusinessCategory(envelope: { classification?: string | undefined; businessCategory?: string | undefined }): EmailBusinessCategory | null {
  if (envelope.classification === "SECURITY") return "SECURITY";
  const category = envelope.businessCategory;
  return category && ["VOUCHER", "PICKUP", "BOOKING", "FINANCE", "PARTNER", "OPERATIONS", "SYSTEM"].includes(category)
    ? category as EmailBusinessCategory : null;
}

export function isSecurityEmail(envelope: {
  subject?: string | null | undefined;
  body?: string | null | undefined;
  html?: string | null | undefined;
  classification?: string | null | undefined;
  badge?: string | null | undefined;
}): boolean {
  if (envelope.classification === "SECURITY") return true;

  const badge = envelope.badge?.toUpperCase() ?? "";
  if (
    badge === "SECURITY" ||
    badge.includes("VERIFICATION") ||
    badge.includes("INVITATION") ||
    badge.includes("PASSWORD")
  ) {
    return true;
  }

  const combined = `${envelope.subject ?? ""} ${envelope.body ?? ""} ${envelope.html ?? ""}`.toLowerCase();
  if (
    // English
    /reset\s+your\s+.*password/i.test(combined) ||
    /verify\s+your\s+.*email/i.test(combined) ||
    /partner\s+invitation/i.test(combined) ||
    /complete\s+onboarding/i.test(combined) ||
    /set\s+password/i.test(combined) ||
    /token\s+validity/i.test(combined) ||
    /account\s+recovery/i.test(combined) ||
    // German
    /passwort\s+(?:zurücksetzen|vergessen)/i.test(combined) ||
    /e-?mail\s+bestätigen/i.test(combined) ||
    /konto\s+aktivieren/i.test(combined) ||
    /einladung/i.test(combined) ||
    // French
    /réinitialis(?:er|ation)\s+du\s+mot\s+de\s+passe/i.test(combined) ||
    /vérifi(?:er|cation)\s+de\s+l'e-?mail/i.test(combined) ||
    // Spanish
    /restablecer\s+contraseña/i.test(combined) ||
    /verificar\s+correo/i.test(combined) ||
    // Arabic
    /إعادة\s+تعيين\s+كلمة\s+المرور/i.test(combined) ||
    /تأكيد\s+البريد/i.test(combined) ||
    // Route / URL / token patterns
    /(?:\/api\/auth|\/auth)?\/(?:reset-password|verify-email|accept-invite|accept-invitation)/i.test(combined) ||
    /(?:token|code|secret|state)=[a-z0-9_\-\.%]+/i.test(combined) ||
    /(?:fp_pw_|fp_inv_|fp_ver_)[a-z0-9_\-\.%]+/i.test(combined) ||
    /\/api\/auth\/reset-password\/[a-z0-9_\-\.%]+/i.test(combined) ||
    /\/reset-password\/[a-z0-9_\-\.%]+/i.test(combined)
  ) {
    return true;
  }

  if (envelope.classification === "OPERATIONAL") return false;
  return false;
}

export function redactSecurityContent(content: string): string {
  if (!content) return "";
  if (content === "[REDACTED - SECURITY MESSAGE]") return content;
  return content
    // Redact full URLs with path tokens (/api/auth/reset-password/<token> or /reset-password/<token> etc.)
    .replace(
      /(https?:\/\/[^\s<"'>]+)?(?:\/api\/auth|\/auth)?\/(?:reset-password|verify-email|accept-invite|accept-invitation)\/[A-Za-z0-9_\-\.%]+(?:\?[^\s<"'>]*)?/gi,
      "[REDACTED SECURITY LINK]"
    )
    // Redact query parameter URLs (/accept-invitation?token=... or /reset-password?token=...)
    .replace(
      /(https?:\/\/[^\s<"'>]+)?(?:\/api\/auth|\/auth)?\/(?:accept-invitation|accept-invite|reset-password|verify-email)(?:\?[^\s<"'>]*)/gi,
      "[REDACTED SECURITY LINK]"
    )
    // Redact query parameter tokens in HTML-escaped (&amp;) or normal query strings (? or &)
    .replace(/((?:[?&]|&amp;)(?:token|code|secret|state)=)[A-Za-z0-9_\-\.%]+/gi, "$1[REDACTED]")
    // Redact standalone token assignments
    .replace(/\b((?:token|code|secret|state)=)[A-Za-z0-9_\-\.%]+/gi, "$1[REDACTED]");
}

export type QueuedMail = Readonly<{ envelope: string; expiresAt: Date; classification?: EmailClassification; priority?: number }>;
export function prepareQueuedMail(
  to: string,
  subject: string,
  body: string,
  expiresAt = new Date(Date.now() + 50 * 60 * 1000),
  html?: string | undefined,
  attachments?: readonly MailAttachment[] | undefined,
  options?: {
    classification?: EmailClassification | undefined;
    businessCategory?: EmailBusinessCategory | undefined;
    badge?: string | undefined;
    voucherBookingId?: string | undefined;
    voucherLocale?: string | undefined;
    voucherBookingVersion?: number | undefined;
    accessUserId?: string | undefined;
    accessPermission?: string | undefined;
    accessBookingId?: string | undefined;
    accessPartnerCompanyId?: string | null | undefined;
    preferenceCategory?: string | undefined;
    securityExpiresAt?: Date | undefined;
    priority?: number | undefined;
  } | undefined
): QueuedMail {
  if (!transport || !settings) throw new Error("SMTP delivery is not configured.");
  const finalHtml = html ?? renderBrandedEmailHtml({ subject, body });
  const isExplicitSecurity = options?.classification === "SECURITY" || options?.businessCategory === "SECURITY";
  const isHeuristicSecurity = isSecurityEmail({
    subject,
    body,
    html: finalHtml,
    badge: options?.badge,
    classification: options?.classification,
  });
  const isSecurity = isExplicitSecurity || isHeuristicSecurity;
  const classification: EmailClassification = isSecurity ? "SECURITY" : (options?.classification ?? "OPERATIONAL");
  const securityExpiresAt = isSecurity ? (options?.securityExpiresAt ?? expiresAt) : undefined;
  const payload = {
    to,
    subject,
    body,
    html: finalHtml,
    classification,
    businessCategory: isSecurity ? "SECURITY" : (options?.businessCategory ?? "OPERATIONS"),
    ...(options?.accessUserId ? { accessUserId: options.accessUserId, accessPermission: options.accessPermission ?? "OWNER", accessBookingId: options.accessBookingId ?? null } : {}),
    ...(options?.accessPartnerCompanyId !== undefined ? { accessPartnerCompanyId: options.accessPartnerCompanyId } : {}),
    ...(options?.preferenceCategory ? { preferenceCategory: options.preferenceCategory } : {}),
    ...(options?.badge ? { badge: options?.badge } : {}),
    ...(options?.voucherBookingId ? {
      voucherBookingId: options.voucherBookingId,
      voucherLocale: options.voucherLocale ?? "en",
      ...(typeof options.voucherBookingVersion === "number" ? { voucherBookingVersion: options.voucherBookingVersion } : {}),
    } : {}),
    ...(securityExpiresAt ? { securityExpiresAt: securityExpiresAt.toISOString() } : {}),
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
  };
  return {
    envelope: sealData(JSON.stringify(payload), "mail-outbox"),
    expiresAt,
    classification,
    priority: isSecurity ? 100 : Math.max(0, Math.min(50, options?.priority ?? 0)),
  };
}
export async function sendTransactionalEmail(
  to: string,
  subject: string,
  body: string,
  html?: string | undefined,
  attachments?: readonly MailAttachment[] | undefined,
  options?: {
    classification?: EmailClassification | undefined;
    businessCategory?: EmailBusinessCategory | undefined;
    badge?: string | undefined;
    voucherBookingId?: string | undefined;
    voucherLocale?: string | undefined;
    voucherBookingVersion?: number | undefined;
    securityExpiresAt?: Date | undefined;
  } | undefined
): Promise<void> {
  await database.outboundMail.create({
    data: prepareQueuedMail(to, subject, body, undefined, html, attachments, options),
  });
}

type Envelope = {
  accessUserId?: string;
  accessPermission?: string;
  accessBookingId?: string | null;
  accessPartnerCompanyId?: string | null;
  preferenceCategory?: string;
  to: string;
  subject: string;
  body: string;
  html?: string;
  classification?: EmailClassification;
  businessCategory?: EmailBusinessCategory;
  badge?: string;
  voucherBookingId?: string;
  voucherLocale?: string;
  voucherBookingVersion?: number;
  securityExpiresAt?: string;
  attachments?: readonly {
    filename: string;
    content: string;
    encoding?: string;
    contentType?: string;
  }[];
};
let activeDeliveryAborted = false;

export function isMailDeliveryAborted(): boolean {
  return activeDeliveryAborted;
}

export function resetMailDeliveryAbort(): void {
  activeDeliveryAborted = false;
}

export async function deliverQueuedMail(send: (message: Envelope & { id: string }) => Promise<void> = async (message) => {
  if (!transport || !settings) throw new Error("SMTP delivery is not configured.");
  const html = message.html ?? renderBrandedEmailHtml({ subject: message.subject, body: message.body });
  await transport.sendMail({
    from: settings.from,
    to: message.to,
    subject: message.subject,
    text: message.body,
    html,
    messageId: `<${message.id}@fourth-piramida.mail>`,
    ...(message.attachments && message.attachments.length > 0 ? {
      attachments: message.attachments.map((att) => ({
        filename: att.filename,
        content: att.encoding === "base64" ? Buffer.from(att.content, "base64") : att.content,
        contentType: att.contentType,
      })),
    } : {}),
  });
}, limit = 20): Promise<{ sent: number; failed: number; expired: number }> {
  const expired = await database.outboundMail.updateMany({ where: {
    expiresAt: { lte: new Date() }, OR: [{ status: "PENDING" }, { status: "FAILED" },
      { status: "SENDING", leaseUntil: { lte: new Date() } }] },
    data: { status: "EXPIRED", envelope: null, leaseUntil: null } });
  // Existing encrypted envelopes are classified without changing their token
  // expiry. Expiring legacy security messages are inspected before bulk mail.
  const legacy = await database.outboundMail.findMany({ where: { classification: null, envelope: { not: null }, expiresAt: { gt: new Date() },
    OR: [{ status: "PENDING" }, { status: "SENDING", leaseUntil: { lte: new Date() } }] },
    orderBy: [{ expiresAt: "asc" }, { id: "asc" }], take: 100, select: { id: true, envelope: true, attempts: true, status: true } });
  for (const row of legacy) {
    try {
      const envelope = JSON.parse(openData(row.envelope!, "mail-outbox")) as Envelope;
      const security = envelope.classification === "SECURITY" || isSecurityEmail(envelope);
      await database.outboundMail.updateMany({ where: { id: row.id, classification: null, attempts: row.attempts, status: row.status },
        data: { classification: security ? "SECURITY" : "OPERATIONAL", priority: security ? 100 : 0 } });
    } catch {
      await database.outboundMail.updateMany({ where: { id: row.id, classification: null, attempts: row.attempts, status: row.status },
        data: { status: "FAILED", leaseUntil: null, lastError: "EnvelopeClassificationUnavailable" } });
    }
  }
  let sent = 0, failed = 0, expiredCount = expired.count;
  for (let index = 0; index < limit && !serviceState.draining && !activeDeliveryAborted; index++) {
    const claim = (operational: boolean) => database.$queryRawUnsafe<{ id: string; envelope: string; attempts: number; expiresAt: Date }[]>(`
      UPDATE ${databaseSchemaSql}.outbound_mail AS mail SET status = 'SENDING', attempts = attempts + 1,
        lease_until = now() + interval '180 seconds'
      WHERE id = (SELECT id FROM ${databaseSchemaSql}.outbound_mail
        WHERE expires_at > now() AND envelope IS NOT NULL AND (NOT $1::boolean OR priority < 100) AND
          (status = 'PENDING' AND next_attempt_at <= now() OR status = 'SENDING' AND lease_until <= now())
        ORDER BY priority DESC, next_attempt_at, id FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING id, envelope, attempts, expires_at AS "expiresAt"`, operational);
    const operationalSlot = index % 5 === 4;
    let rows = await claim(operationalSlot);
    if (!rows.length && operationalSlot) rows = await claim(false);
    const row = rows[0];
    if (!row) break;
    try {
      const envelope = JSON.parse(openData(row.envelope, "mail-outbox")) as Envelope;
      const isSecurity = envelope.classification === "SECURITY" || isSecurityEmail(envelope);
      if (!isSecurity && envelope.accessUserId) {
        const { resolveAccess, assertActive, assertBookingAccess } = await import("./modules/access/access.service.js");
        const { hasPermission } = await import("@fourth-piramida/access");
        const access = await resolveAccess(envelope.accessUserId);
        let allowed = Boolean(access);
        if (access) {
          try { assertActive(access); if (!hasPermission(access, envelope.accessPermission ?? "OWNER")) allowed = false;
            if (envelope.accessPartnerCompanyId !== undefined && access.partnerCompanyId !== envelope.accessPartnerCompanyId) allowed = false;
            if (envelope.preferenceCategory && !await database.user.findFirst({ where: { id: access.userId, email: envelope.to,
              notificationPreferences: { none: { category: envelope.preferenceCategory, enabled: false } } }, select: { id: true } })) allowed = false;
              if (access.partnerCompanyId && (await database.partnerCompany.findUnique({ where: { id: access.partnerCompanyId }, select: { status: true } }))?.status !== "ACTIVE") allowed = false;
            if (envelope.accessBookingId) await assertBookingAccess(access, envelope.accessBookingId);
            else if (!access.owner && access.bookingScope === "ASSIGNED") allowed = false;
            if (envelope.voucherBookingId && !hasPermission(access, "bookings.documents")) allowed = false;
          } catch { allowed = false; }
        }
        if (!allowed) {
          const result = await database.outboundMail.updateMany({ where: { id: row.id, status: "SENDING", attempts: row.attempts },
            data: { status: "EXPIRED", envelope: null, leaseUntil: null, lastError: "RecipientAccessRevoked" } });
          expiredCount += result.count;
          continue;
        }
      }
      const secExpiryStr = envelope.securityExpiresAt;
      const secExpiry = secExpiryStr ? new Date(secExpiryStr) : (isSecurity && row.expiresAt ? new Date(row.expiresAt) : null);
      if (isSecurity && (!secExpiry || Number.isNaN(secExpiry.getTime()) || secExpiry.getTime() <= Date.now())) {
        if (activeDeliveryAborted) return { sent, failed, expired: expiredCount };
        const result = await database.outboundMail.updateMany({
          where: { id: row.id, status: "SENDING", attempts: row.attempts },
          data: { status: "EXPIRED", envelope: null, leaseUntil: null, lastError: "SecurityTokenExpired" },
        });
        expiredCount += result.count;
        continue;
      }
      if (envelope.voucherBookingId && (!envelope.attachments || envelope.attachments.length === 0)) {
        try {
          const { renderVoucherPdfBytes, BookingVersionSupersededError } = await import("./modules/documents/document-pdf.service.js");
          const rendered = await renderVoucherPdfBytes(
            envelope.voucherBookingId,
            envelope.voucherLocale ?? "en",
            envelope.voucherBookingVersion
          );
          if (rendered && rendered.bytes && rendered.bytes.length > 0) {
            envelope.attachments = [{
              filename: rendered.filename,
              content: Buffer.from(rendered.bytes).toString("base64"),
              encoding: "base64",
              contentType: "application/pdf",
            }];
          } else {
            throw new Error("VoucherPdfUnavailable");
          }
        } catch (voucherErr) {
          const isSuperseded = voucherErr instanceof Error && voucherErr.name === "BookingVersionSupersededError";
          if (isSuperseded) {
            if (activeDeliveryAborted) return { sent, failed, expired: expiredCount };
            const result = await database.outboundMail.updateMany({
              where: { id: row.id, status: "SENDING", attempts: row.attempts },
              data: { status: "EXPIRED", envelope: null, leaseUntil: null, lastError: "BookingVersionSuperseded" },
            });
            expiredCount += result.count;
            continue;
          }
          throw voucherErr instanceof Error ? voucherErr : new Error("VoucherPdfUnavailable");
        }
      }
      assertDatabaseJobOwnership();
      await send({ ...envelope, id: row.id });
      if (activeDeliveryAborted) {
        return { sent, failed, expired: expiredCount };
      }
      try {
        await database.administrativeAuditEvent.create({
          data: {
            category: "COMMUNICATIONS",
            entityType: "OUTBOUND_MAIL",
            entityId: row.id,
            action: "EMAIL_SENT",
            detail: JSON.stringify({
              to: envelope.to,
              subject: envelope.subject,
              classification: isSecurity ? "SECURITY" : "OPERATIONAL",
              businessCategory: emailBusinessCategory({ ...envelope, classification: isSecurity ? "SECURITY" : "OPERATIONAL" }),
              body: isSecurity ? "[REDACTED - SECURITY MESSAGE]" : envelope.body,
              html: isSecurity ? null : envelope.html,
              redacted: isSecurity,
              attachments: envelope.attachments?.map((att) => ({
                filename: att.filename,
                contentType: att.contentType,
              })),
            }),
          },
        });
      } catch {
        // Safe fallback if audit recording encounters an issue
      }
      const result = await database.outboundMail.updateMany({ where: { id: row.id, status: "SENDING", attempts: row.attempts },
        data: { status: "SENT", sentAt: new Date(), envelope: null, leaseUntil: null, lastError: null } });
      sent += result.count;
    } catch (error) {
      if (activeDeliveryAborted) {
        return { sent, failed, expired: expiredCount };
      }
      const errorName = error instanceof Error ? error.name : "DeliveryError";
      const result = await database.outboundMail.updateMany({ where: { id: row.id, status: "SENDING", attempts: row.attempts },
        data: { status: row.attempts >= 8 ? "FAILED" : "PENDING", leaseUntil: null,
          nextAttemptAt: new Date(Date.now() + Math.min(3600000, 60000 * 2 ** (row.attempts - 1))),
          lastError: /^[A-Za-z0-9_]{1,80}$/.test(errorName) ? errorName : "DeliveryError" } });
      failed += result.count;
    }
  }
  return { sent, failed, expired: expiredCount };
}

let activeDeliveryPromise: Promise<{ sent: number; failed: number; expired: number }> | null = null;
let queuedDeliveryRequested = false;

export function triggerOutboundMailDelivery(
  deliver: () => Promise<{ sent: number; failed: number; expired: number }> = deliverQueuedMail,
): Promise<{ sent: number; failed: number; expired: number }> | null {
  if (serviceState.draining || activeDeliveryAborted) return null;
  if (!transport || !settings) return null;

  if (activeDeliveryPromise) {
    queuedDeliveryRequested = true;
    return activeDeliveryPromise;
  }

  const run = async (): Promise<{ sent: number; failed: number; expired: number }> => {
    try {
      return await deliver();
    } catch (err) {
      console.error("[MailDispatcher] Background delivery error:", err);
      return { sent: 0, failed: 0, expired: 0 };
    } finally {
      activeDeliveryPromise = null;
      if (queuedDeliveryRequested && !serviceState.draining && !activeDeliveryAborted) {
        queuedDeliveryRequested = false;
        void triggerOutboundMailDelivery();
      }
    }
  };

  activeDeliveryPromise = run();
  return activeDeliveryPromise;
}

export type MailDrainResult = {
  completed: boolean;
  timedOut: boolean;
};

export async function joinActiveMailDelivery(timeoutMs = 18000): Promise<MailDrainResult> {
  if (!activeDeliveryPromise) {
    return { completed: true, timedOut: false };
  }

  let timer: NodeJS.Timeout | null = null;
  let didTimeOut = false;

  const timeoutPromise = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      didTimeOut = true;
      resolve();
    }, timeoutMs);
  });

  try {
    await Promise.race([activeDeliveryPromise, timeoutPromise]);
  } catch {
    // Discard error during shutdown drain
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (didTimeOut) {
    activeDeliveryAborted = true;
    try {
      transport?.close();
    } catch {
      // Discard transport close error
    }
    if (activeDeliveryPromise) {
      try {
        await Promise.race([
          activeDeliveryPromise,
          new Promise<void>((r) => setTimeout(r, 1000)),
        ]);
      } catch {}
    }
    return { completed: false, timedOut: true };
  }

  return { completed: true, timedOut: false };
}
