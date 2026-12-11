import { permittedRecipients } from "../access/notification-access.js";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { mailDeliveryConfigured } from "../../mail.js";
import { prepareLocalizedTransactionalEmail } from "../localization/localized-email.js";

type Transaction = Pick<typeof database, "user" | "notification" | "notificationPreference" | "outboundMail">;

const FIELD_LABELS: Record<string, string> = {
  legalName: "Legal name",
  displayName: "Display name",
  country: "Country",
  city: "City",
  businessType: "Business type",
  website: "Website",
  contactName: "Contact name",
  contactEmail: "Contact email",
  contactPhone: "Contact phone",
  preferredSettlementCurrency: "Settlement currency",
  estimatedMonthlyVolume: "Monthly volume",
  applicationNotes: "Notes",
};

export async function notifyPartnerProfileUpdated(
  tx: Transaction,
  partnerCompanyId: string,
  eventId: string,
  changedFieldKeys?: string[],
) {
  const users = await permittedRecipients(tx, await tx.user.findMany({
    where: {
      partnerCompanyId,
      role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] },
    },
    select: { id: true, role: true, email: true },
  }), "settings.view", null);
  if (!users.length) return;

  const disabled = new Set(
    (await tx.notificationPreference.findMany({
      where: {
        userId: { in: users.map((u) => u.id) },
        category: "MESSAGE",
        enabled: false,
      },
      select: { userId: true },
    })).map((preference) => preference.userId)
  );

  const recipients = users.filter((user) => !disabled.has(user.id));
  if (!recipients.length) return;

  const title = "Company profile updated";
  const fields = changedFieldKeys?.filter((k) => k in FIELD_LABELS) ?? [];
  const fieldsText = fields.length > 0
    ? ` (${fields.map((k) => FIELD_LABELS[k] ?? k).join(", ")})`
    : "";
  const body = `Platform operations updated your company profile details${fieldsText}.`;

  const created = await tx.notification.createManyAndReturn({
    data: recipients.map((user) => ({
      recipientUserId: user.id,
      category: "MESSAGE",
      priority: "HIGH",
      title,
      body,
      deepLink: "/partner/settings?tab=profile",
      sourceEntityType: "partner_company",
      sourceEntityId: eventId,
    })),
    skipDuplicates: true,
    select: { recipientUserId: true, body: true },
  });

  if (mailDeliveryConfigured()) {
    try {
      const emailDisabled = new Set((await tx.notificationPreference.findMany({
        where: {
          userId: { in: recipients.map((u) => u.id) },
          category: "EMAIL_MESSAGE",
          enabled: false,
        },
        select: { userId: true },
      })).map((p) => p.userId));

      for (const notification of created) {
        const user = recipients.find((recipient) => recipient.id === notification.recipientUserId);
        if (!user || emailDisabled.has(user.id)) continue;
        await tx.outboundMail.create({
          data: await prepareLocalizedTransactionalEmail(
            user.email,
            user.id,
            title,
            "Platform operations updated your company profile details. Review your organization settings.",
            {},
            new Date(Date.now() + 24 * 3600000),
            {
              ctaUrl: `${env.WEB_ORIGIN}/partner/settings?tab=profile`,
              ctaLabel: "View Organization Settings",
              badge: "COMPANY PROFILE",
              businessCategory: "PARTNER",
            },
          ),
        });
      }
    } catch {
      // In-app notifications have been committed; mail preparation failures do not block the transaction.
    }
  }
}

export async function notifyPartnerStatusChanged(
  tx: Transaction,
  partnerCompanyId: string,
  eventId: string,
  fromStatus: string,
  toStatus: string,
  reason?: string | null,
) {
  const users = await permittedRecipients(tx, await tx.user.findMany({
    where: {
      partnerCompanyId,
      role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] },
    },
    select: { id: true, role: true, email: true },
  }), "settings.view", null);
  if (!users.length) return;

  const disabled = new Set(
    (await tx.notificationPreference.findMany({
      where: {
        userId: { in: users.map((u) => u.id) },
        category: "MESSAGE",
        enabled: false,
      },
      select: { userId: true },
    })).map((preference) => preference.userId)
  );

  const recipients = users.filter((user) => !disabled.has(user.id));
  if (!recipients.length) return;

  const title = "Partner status updated";
  const body = `Your company status was changed from ${fromStatus} to ${toStatus}.${reason ? ` Reason: ${reason}` : ""}`;

  const created = await tx.notification.createManyAndReturn({
    data: recipients.map((user) => ({
      recipientUserId: user.id,
      category: "MESSAGE",
      priority: "HIGH",
      title,
      body,
      deepLink: "/partner/settings?tab=profile",
      sourceEntityType: "partner_company",
      sourceEntityId: eventId,
    })),
    skipDuplicates: true,
    select: { recipientUserId: true, body: true },
  });

  if (mailDeliveryConfigured()) {
    try {
      const emailDisabled = new Set((await tx.notificationPreference.findMany({
        where: {
          userId: { in: recipients.map((u) => u.id) },
          category: "EMAIL_MESSAGE",
          enabled: false,
        },
        select: { userId: true },
      })).map((p) => p.userId));

      for (const notification of created) {
        const user = recipients.find((recipient) => recipient.id === notification.recipientUserId);
        if (!user || emailDisabled.has(user.id)) continue;
        await tx.outboundMail.create({
          data: await prepareLocalizedTransactionalEmail(
            user.email,
            user.id,
            title,
            "Your company status was updated. Review your organization settings.",
            {},
            new Date(Date.now() + 24 * 3600000),
            {
              ctaUrl: `${env.WEB_ORIGIN}/partner/settings?tab=profile`,
              ctaLabel: "View Organization Settings",
              badge: "ORGANIZATION STATUS",
              businessCategory: "PARTNER",
            },
          ),
        });
      }
    } catch {
      // In-app notifications have been committed; mail preparation failures do not block the transaction.
    }
  }
}
