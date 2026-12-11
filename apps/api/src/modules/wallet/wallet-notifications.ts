import { assertDatabaseJobOwnership } from "@fourth-piramida/database";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { mailDeliveryConfigured, prepareQueuedMail } from "../../mail.js";
import { operationalError } from "../../operational-error.js";
import { permittedRecipients } from "../access/notification-access.js";
import { prepareLocalizedTransactionalEmail } from "../localization/localized-email.js";
import { renderBrandedEmailHtml } from "../notifications/email-template.js";

type Transaction = Pick<typeof database, "user" | "notification" | "notificationPreference" | "walletMailIntent" | "partnerCompany">;
type Recipient = { id: string; partnerCompanyId: string | null };
type Notice = {
  sourceEntityType: string;
  sourceEntityId: string;
  title: string;
  body: string;
  deepLink: string;
  requiredPermission: string;
  priority?: "NORMAL" | "HIGH";
  badge?: string;
  ctaLabel?: string;
};

export async function dispatchWalletNotification(tx: Transaction, recipients: readonly Recipient[], notice: Notice) {
  const delivery = { notificationsCreated: 0, emailsQueued: 0 };
  if (!recipients.length) return delivery;

  const mailConfigured = mailDeliveryConfigured();
  const preferences = await tx.notificationPreference.findMany({
    where: { userId: { in: recipients.map(user => user.id) }, category: { in: mailConfigured ? ["WALLET", "EMAIL_WALLET"] : ["WALLET"] }, enabled: false },
    select: { userId: true, category: true },
  });
  const disabled = new Set(preferences.map(row => `${row.category}:${row.userId}`));
  const { sourceEntityType, sourceEntityId, title, body, deepLink, requiredPermission } = notice;
  const common = { sourceEntityType, sourceEntityId, title, body, deepLink, requiredPermission };
  const inbox = recipients.filter(user => !disabled.has(`WALLET:${user.id}`));
  if (inbox.length) {
    const inboxBody = Array.from(body);
    const result = await tx.notification.createMany({
      data: inbox.map(user => ({ ...common, body: inboxBody.length > 1000 ? `${inboxBody.slice(0, 999).join("")}…` : body,
        recipientUserId: user.id, category: "WALLET", priority: notice.priority ?? "NORMAL" })),
      skipDuplicates: true,
    });
    delivery.notificationsCreated = result.count;
  }

  const email = mailConfigured ? recipients.filter(user => !disabled.has(`EMAIL_WALLET:${user.id}`)) : [];
  if (email.length) {
    const expiresAt = new Date(Date.now() + 24 * 3600000);
    // Persist the intent with the Wallet action. The worker renders and stages mail in its own transaction.
    const result = await tx.walletMailIntent.createMany({
      data: email.map(user => ({ ...common, recipientId: user.id, partnerCompanyId: user.partnerCompanyId,
        badge: notice.badge ?? "WALLET", ctaLabel: notice.ctaLabel ?? "Open Wallet", expiresAt })),
      skipDuplicates: true,
    });
    delivery.emailsQueued = result.count;
  }
  return delivery;
}

export async function stageWalletMailIntents(limit = 50) {
  if (!mailDeliveryConfigured()) return { staged: 0, failed: 0 };

  const at = new Date();
  const expired = await database.walletMailIntent.findMany({ where: { expiresAt: { lte: at } }, take: limit, select: { id: true }, orderBy: { expiresAt: "asc" } });
  if (expired.length) await database.walletMailIntent.deleteMany({ where: { id: { in: expired.map(intent => intent.id) } } });
  const ready = await database.walletMailIntent.findMany({
    where: { processedAt: null, nextAttemptAt: { lte: at }, expiresAt: { gt: at } },
    orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }], take: limit,
  });
  let staged = 0, failed = 0;
  for (const intent of ready) {
    assertDatabaseJobOwnership();
    const pending = { id: intent.id, processedAt: null, attempts: intent.attempts } as const;
    try {
      const user = await database.user.findFirst({ where: {
        id: intent.recipientId,
        partnerCompanyId: intent.partnerCompanyId,
        role: { in: intent.partnerCompanyId ? ["PARTNER_ADMIN", "PARTNER_STAFF"] : ["PLATFORM_ADMIN", "PLATFORM_STAFF"] },
        ...(intent.partnerCompanyId ? { partnerCompany: { status: "ACTIVE" } } : {}),
      }, select: { id: true, email: true } });
      const optedOut = await database.notificationPreference.findFirst({ where: { userId: intent.recipientId, category: "EMAIL_WALLET", enabled: false }, select: { userId: true } });
      if (!user || optedOut || !(await permittedRecipients(database, [user], intent.requiredPermission)).length) {
        await database.walletMailIntent.updateMany({ where: pending, data: { processedAt: new Date(), lastError: "RecipientUnavailable" } });
        continue;
      }

      const ctaUrl = new URL(intent.deepLink, env.WEB_ORIGIN).toString();
      const options = { businessCategory: "FINANCE" as const, badge: intent.badge,
        accessPartnerCompanyId: intent.partnerCompanyId, preferenceCategory: "EMAIL_WALLET" };
      let mail;
      try {
        mail = await prepareLocalizedTransactionalEmail(user.email, user.id, intent.title, intent.body, {}, intent.expiresAt,
          { ...options, ctaUrl, ctaLabel: intent.ctaLabel, accessPermission: intent.requiredPermission });
      } catch (error) {
        console.warn(JSON.stringify({ event: "wallet_mail_template_fallback", intentId: intent.id, ...operationalError(error) }));
        const html = renderBrandedEmailHtml({ subject: intent.title, body: intent.body, ctaUrl, ctaLabel: intent.ctaLabel, badge: intent.badge });
        mail = prepareQueuedMail(user.email, intent.title, `${intent.body}\n\n${intent.ctaLabel}: ${ctaUrl}`, intent.expiresAt, html, undefined,
          { ...options, accessUserId: user.id, accessPermission: intent.requiredPermission });
      }

      const committed = await database.$transaction(async tx => {
        assertDatabaseJobOwnership();
        const now = new Date();
        const result = await tx.walletMailIntent.updateMany({ where: { ...pending, expiresAt: { gt: now } },
          data: { processedAt: now, lastError: null } });
        if (result.count !== 1) return false;
        await tx.outboundMail.create({ data: mail });
        assertDatabaseJobOwnership();
        return true;
      });
      if (committed) staged++;
    } catch (error) {
      assertDatabaseJobOwnership();
      const retryMs = Math.min(3600000, 60000 * 2 ** Math.min(intent.attempts, 6));
      const diagnostic = operationalError(error);
      const result = await database.walletMailIntent.updateMany({ where: pending, data: {
        attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + retryMs), lastError: diagnostic.errorName.slice(0, 80),
      } });
      if (result.count) {
        failed++;
        console.error(JSON.stringify({ event: "wallet_mail_staging_failed", intentId: intent.id, ...diagnostic }));
      }
    }
  }
  return { staged, failed };
}

export async function notifyTopUpSubmitted(tx: Transaction, partnerCompanyId: string, topUpId: string, amount: string, currency: string) {
  const requiredPermission = "wallet.approve";
  const partner = await tx.partnerCompany.findUnique({ where: { id: partnerCompanyId }, select: { legalName: true } });
  const reviewers = await permittedRecipients(tx, await tx.user.findMany({
    where: { role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } }, select: { id: true, partnerCompanyId: true },
  }), requiredPermission);
  await dispatchWalletNotification(tx, reviewers, {
    sourceEntityType: "wallet_topup_submit", sourceEntityId: topUpId, requiredPermission,
    title: "New deposit proof submitted", body: `${partner?.legalName ?? "Partner"} submitted a deposit of ${amount} ${currency} for review.`,
    deepLink: `/wallets?partnerId=${partnerCompanyId}&itemId=${topUpId}`, badge: "WALLET DEPOSIT", ctaLabel: "View Wallet",
  });
}

export async function notifyPayoutPaid(tx: Transaction, partnerCompanyId: string, payoutId: string, amount: string, currency: string,
  bankReference: string, feeDeducted?: string | null, feeReason?: string | null) {
  const requiredPermission = "wallet.view";
  const users = await permittedRecipients(tx, await tx.user.findMany({
    where: { partnerCompanyId, role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] } }, select: { id: true, partnerCompanyId: true },
  }), requiredPermission);
  const feeText = feeDeducted && Number(feeDeducted) > 0
    ? ` (Bank wire fee deducted: ${feeDeducted} ${currency}${feeReason ? ` - ${feeReason}` : ""})` : "";
  await dispatchWalletNotification(tx, users, {
    sourceEntityType: "wallet_payout_paid", sourceEntityId: payoutId, requiredPermission, title: "Withdrawal paid to your bank",
    body: `Your bank payout of ${amount} ${currency} has been processed and sent${feeText} (Bank Ref: ${bankReference}).`,
    deepLink: `/partner/wallet?itemId=${payoutId}`, badge: "PAYOUT COMPLETED", ctaLabel: "View Wallet",
  });
}

export async function notifyReceivingMethodPublished(tx: Transaction, revisionId: string, methodName: string, currencies: string[], isUpdate: boolean) {
  const requiredPermission = "wallet.view";
  const users = await permittedRecipients(tx, await tx.user.findMany({
    where: { role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] }, partnerCompany: { status: "ACTIVE" }, suspendedAt: null },
    select: { id: true, partnerCompanyId: true },
  }), requiredPermission);
  await dispatchWalletNotification(tx, users, {
    sourceEntityType: "wallet_receiving_method", sourceEntityId: revisionId, requiredPermission,
    title: isUpdate ? "Platform receiving bank account updated" : "New platform receiving bank account published",
    body: isUpdate
      ? `Official receiving bank details for "${methodName}" (${currencies.join(", ")}) have been updated. Please review the updated bank instructions before making your next transfer.`
      : `New official receiving bank account "${methodName}" (${currencies.join(", ")}) is now available for offline top-ups.`,
    deepLink: "/partner/wallet?tab=top-ups", badge: "COMPANY BANK", ctaLabel: "View Wallet",
  });
}
