import { permittedRecipients } from "../access/notification-access.js";
import { randomUUID } from "node:crypto";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { mailDeliveryConfigured } from "../../mail.js";
import { prepareLocalizedTransactionalEmail } from "../localization/localized-email.js";

export class PartnerCurrencyRequestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PartnerCurrencyRequestValidationError";
  }
}

export async function checkAndApplyScheduledCurrency(partnerCompanyId: string): Promise<void> {
  const company = await database.partnerCompany.findUnique({
    where: { id: partnerCompanyId },
    select: {
      id: true,
      scheduledSettlementCurrency: true,
      scheduledSettlementCurrencyEffectiveAt: true,
    },
  });

  if (
    company?.scheduledSettlementCurrency &&
    company.scheduledSettlementCurrencyEffectiveAt &&
    company.scheduledSettlementCurrencyEffectiveAt <= new Date()
  ) {
    const now = new Date();
    const appliedCurrency = company.scheduledSettlementCurrency;
    await database.$transaction([
      database.partnerCompany.update({
        where: { id: partnerCompanyId },
        data: {
          preferredSettlementCurrency: appliedCurrency,
          scheduledSettlementCurrency: null,
          scheduledSettlementCurrencyEffectiveAt: null,
        },
      }),
      database.partnerCurrencyChangeRequest.updateMany({
        where: {
          partnerCompanyId,
          status: "APPROVED",
          appliedAt: null,
        },
        data: { appliedAt: now },
      }),
    ]);

    // Notify Partner Operators / Admins
    try {
      const partnerUsers = await permittedRecipients(database, await database.user.findMany({
        where: {
          partnerCompanyId,
          role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] },
        },
        select: { id: true, email: true },
      }), { platform: "partners.view", partner: "settings.view" }, null);

      const title = "Scheduled settlement currency is now active";
      const body = `Your scheduled currency transition has taken effect. Your active settlement currency is now ${appliedCurrency}.`;

      if (partnerUsers.length > 0) {
        await database.notification.createMany({
          data: partnerUsers.map((u) => ({
            recipientUserId: u.id,
            category: "FINANCE",
            priority: "HIGH",
            title,
            body,
            deepLink: "/partner/settings?tab=profile",
            sourceEntityType: "PARTNER_CURRENCY_REQUEST",
            sourceEntityId: randomUUID(),
          })),
        });

        if (mailDeliveryConfigured()) {
          for (const user of partnerUsers) {
            try {
              await database.outboundMail.create({
                data: await prepareLocalizedTransactionalEmail(
                  user.email,
                  user.id,
                  title,
                  body,
                  {},
                  new Date(Date.now() + 24 * 3600000),
                  {
                    ctaUrl: `${env.WEB_ORIGIN}/partner/settings?tab=profile`,
                    ctaLabel: "View Organization Settings",
                    badge: "CURRENCY ACTIVE",
                    businessCategory: "PARTNER",
                    details: [{ label: "Active Currency", value: appliedCurrency }],
                  },
                ),
              });
            } catch {
              // Ignore email sending errors
            }
          }
        }
      }
    } catch {
      // Ignore notification failures
    }
  }
}

/**
 * Sweeps all partner companies and applies any scheduled currency transitions
 * whose effective time has arrived. Safe and idempotent.
 */
export async function applyDueScheduledCurrencies(now: Date = new Date()): Promise<{ appliedCount: number; partnerIds: string[] }> {
  const dueCompanies = await database.partnerCompany.findMany({
    where: {
      scheduledSettlementCurrency: { not: null },
      scheduledSettlementCurrencyEffectiveAt: { lte: now },
    },
    select: { id: true },
  });

  const appliedPartnerIds: string[] = [];
  for (const company of dueCompanies) {
    try {
      await checkAndApplyScheduledCurrency(company.id);
      appliedPartnerIds.push(company.id);
    } catch (error) {
      console.error(`Failed to apply scheduled currency for partner ${company.id}:`, error);
    }
  }

  return { appliedCount: appliedPartnerIds.length, partnerIds: appliedPartnerIds };
}

export class PartnerCurrencyRequestService {
  async submitRequest(
    partnerCompanyId: string,
    requestedByUserId: string,
    input: { requestedCurrency: string; partnerNotes?: string | null | undefined },
  ) {
    await checkAndApplyScheduledCurrency(partnerCompanyId);

    const partner = await database.partnerCompany.findUnique({
      where: { id: partnerCompanyId },
      select: {
        id: true,
        legalName: true,
        displayName: true,
        preferredSettlementCurrency: true,
      },
    });

    if (!partner) {
      throw new PartnerCurrencyRequestValidationError("Partner company was not found.");
    }

    const requested = input.requestedCurrency.trim().toUpperCase();
    const currency = await database.settlementCurrency.findUnique({
      where: { code: requested },
      select: { isEnabled: true, displayName: true },
    });

    if (!currency || !currency.isEnabled) {
      throw new PartnerCurrencyRequestValidationError("The requested currency is not an enabled settlement currency.");
    }

    const currentCurrency = partner.preferredSettlementCurrency?.trim() || "USD";
    if (currentCurrency === requested) {
      throw new PartnerCurrencyRequestValidationError("The requested currency is already your active settlement currency.");
    }

    // Cancel any older pending requests so there is only 1 active request per partner
    await database.partnerCurrencyChangeRequest.updateMany({
      where: {
        partnerCompanyId,
        status: "PENDING",
      },
      data: {
        status: "CANCELLED",
      },
    });

    const created = await database.partnerCurrencyChangeRequest.create({
      data: {
        partnerCompanyId,
        currentCurrency,
        requestedCurrency: requested,
        status: "PENDING",
        partnerNotes: input.partnerNotes?.trim() || null,
        requestedByUserId,
      },
      include: {
        requestedBy: { select: { id: true, name: true, email: true } },
      },
    });

    // Notify Platform Admins
    try {
      const admins = await permittedRecipients(database, await database.user.findMany({
        where: { role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } },
        select: { id: true, email: true },
      }), { platform: "partners.view", partner: "settings.view" }, null);

      const partnerName = partner.displayName || partner.legalName;
      const title = "Currency change requested";
      const body = `${partnerName} requested to change settlement currency from ${currentCurrency} to ${requested}.${input.partnerNotes ? ` Reason: ${input.partnerNotes.trim()}` : ""}`;

      await database.notification.createMany({
        data: admins.map((admin) => ({
          recipientUserId: admin.id,
          category: "FINANCE",
          priority: "HIGH",
          title,
          body,
          deepLink: `/partners/${partnerCompanyId}?tab=currency-requests`,
          sourceEntityType: "PARTNER_CURRENCY_REQUEST",
          sourceEntityId: randomUUID(),
        })),
      });

      if (mailDeliveryConfigured()) {
        for (const admin of admins) {
          try {
            await database.outboundMail.create({
              data: await prepareLocalizedTransactionalEmail(
                admin.email,
                admin.id,
                title,
                body,
                {},
                new Date(Date.now() + 24 * 3600000),
                {
                  ctaUrl: `${env.WEB_ORIGIN}/partners/${partnerCompanyId}?tab=currency-requests`,
                  ctaLabel: "Review Currency Request",
                  badge: "CURRENCY REQUEST",
                  businessCategory: "PARTNER",
                  details: [
                    { label: "Partner", value: partnerName },
                    { label: "Current Currency", value: currentCurrency },
                    { label: "Requested Currency", value: `${requested} (${currency.displayName})` },
                    ...(input.partnerNotes?.trim() ? [{ label: "Reason", value: input.partnerNotes.trim() }] : []),
                  ],
                },
              ),
            });
          } catch {
            // Ignore outbound mail failures to not block submission
          }
        }
      }
    } catch {
      // Notification errors do not block request creation
    }

    return created;
  }

  async listRequests(partnerCompanyId: string) {
    await checkAndApplyScheduledCurrency(partnerCompanyId);

    return database.partnerCurrencyChangeRequest.findMany({
      where: { partnerCompanyId },
      include: {
        requestedBy: { select: { id: true, name: true, email: true } },
        reviewedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async listPendingRequestsGlobal() {
    return database.partnerCurrencyChangeRequest.findMany({
      where: { status: "PENDING" },
      include: {
        partnerCompany: {
          select: {
            id: true,
            legalName: true,
            displayName: true,
            preferredSettlementCurrency: true,
            scheduledSettlementCurrency: true,
            scheduledSettlementCurrencyEffectiveAt: true,
          },
        },
        requestedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async cancelRequest(partnerCompanyId: string, requestId: string, _userId: string) {
    const existing = await database.partnerCurrencyChangeRequest.findFirst({
      where: { id: requestId, partnerCompanyId },
    });

    if (!existing) {
      throw new PartnerCurrencyRequestValidationError("Currency change request was not found.");
    }

    if (existing.status !== "PENDING") {
      throw new PartnerCurrencyRequestValidationError("Only pending currency change requests can be cancelled.");
    }

    const updated = await database.partnerCurrencyChangeRequest.update({
      where: { id: requestId },
      data: { status: "CANCELLED" },
    });

    try {
      const admins = await permittedRecipients(database, await database.user.findMany({
        where: { role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } },
        select: { id: true, email: true },
      }), { platform: "partners.view", partner: "settings.view" }, null);
      const partner = await database.partnerCompany.findUnique({
        where: { id: partnerCompanyId },
        select: { legalName: true, displayName: true },
      });
      const partnerName = partner?.displayName || partner?.legalName || "Partner";
      const title = "Currency change request withdrawn";
      const body = `${partnerName} withdrew their request to change settlement currency to ${existing.requestedCurrency}.`;

      await database.notification.createMany({
        data: admins.map((admin) => ({
          recipientUserId: admin.id,
          category: "FINANCE",
          priority: "NORMAL",
          title,
          body,
          deepLink: `/partners/${partnerCompanyId}?tab=currency-requests`,
          sourceEntityType: "PARTNER_CURRENCY_REQUEST",
          sourceEntityId: randomUUID(),
        })),
      });
    } catch {
      // Ignore notification failures
    }

    return updated;
  }

  async decideRequest(
    requestId: string,
    adminUserId: string,
    input: {
      decision: "APPROVE_INSTANT" | "APPROVE_SCHEDULED" | "REJECT";
      effectiveDate?: string | Date | null | undefined;
      adminNotes?: string | null | undefined;
    },
  ) {
    const request = await database.partnerCurrencyChangeRequest.findUnique({
      where: { id: requestId },
      include: { partnerCompany: true },
    });

    if (!request) {
      throw new PartnerCurrencyRequestValidationError("Currency change request was not found.");
    }

    if (request.status !== "PENDING") {
      throw new PartnerCurrencyRequestValidationError("This currency change request has already been reviewed.");
    }

    const now = new Date();
    let updatedRequest;

    if (input.decision === "APPROVE_INSTANT") {
      const [req] = await database.$transaction([
        database.partnerCurrencyChangeRequest.update({
          where: { id: requestId },
          data: {
            status: "APPROVED",
            effectiveDate: now,
            appliedAt: now,
            reviewedByUserId: adminUserId,
            reviewedAt: now,
            adminNotes: input.adminNotes?.trim() || null,
          },
          include: {
            requestedBy: { select: { id: true, name: true, email: true } },
            reviewedBy: { select: { id: true, name: true, email: true } },
          },
        }),
        database.partnerCompany.update({
          where: { id: request.partnerCompanyId },
          data: {
            preferredSettlementCurrency: request.requestedCurrency,
            scheduledSettlementCurrency: null,
            scheduledSettlementCurrencyEffectiveAt: null,
          },
        }),
      ]);
      updatedRequest = req;
    } else if (input.decision === "APPROVE_SCHEDULED") {
      if (!input.effectiveDate) {
        throw new PartnerCurrencyRequestValidationError("Effective date is required for scheduled currency approval.");
      }
      const effDate = new Date(input.effectiveDate);
      if (isNaN(effDate.getTime()) || effDate.getTime() <= now.getTime()) {
        throw new PartnerCurrencyRequestValidationError("Scheduled effective date must be in the future (e.g. tomorrow).");
      }

      const [req] = await database.$transaction([
        database.partnerCurrencyChangeRequest.update({
          where: { id: requestId },
          data: {
            status: "APPROVED",
            effectiveDate: effDate,
            appliedAt: null,
            reviewedByUserId: adminUserId,
            reviewedAt: now,
            adminNotes: input.adminNotes?.trim() || null,
          },
          include: {
            requestedBy: { select: { id: true, name: true, email: true } },
            reviewedBy: { select: { id: true, name: true, email: true } },
          },
        }),
        database.partnerCompany.update({
          where: { id: request.partnerCompanyId },
          data: {
            scheduledSettlementCurrency: request.requestedCurrency,
            scheduledSettlementCurrencyEffectiveAt: effDate,
          },
        }),
      ]);
      updatedRequest = req;
    } else {
      updatedRequest = await database.partnerCurrencyChangeRequest.update({
        where: { id: requestId },
        data: {
          status: "REJECTED",
          reviewedByUserId: adminUserId,
          reviewedAt: now,
          adminNotes: input.adminNotes?.trim() || null,
        },
        include: {
          requestedBy: { select: { id: true, name: true, email: true } },
          reviewedBy: { select: { id: true, name: true, email: true } },
        },
      });
    }

    // Notify Partner Operators / Admins
    try {
      const partnerUsers = await permittedRecipients(database, await database.user.findMany({
        where: {
          partnerCompanyId: request.partnerCompanyId,
          role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] },
        },
        select: { id: true, email: true },
      }), { platform: "partners.view", partner: "settings.view" }, null);

      let title = "";
      let body = "";
      if (input.decision === "APPROVE_INSTANT") {
        title = "Settlement currency updated";
        body = `Your request to change settlement currency to ${request.requestedCurrency} was approved and is effective immediately.`;
      } else if (input.decision === "APPROVE_SCHEDULED") {
        const dateStr = new Date(input.effectiveDate!).toLocaleDateString("en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
        });
        title = "Settlement currency change scheduled";
        body = `Your request to change settlement currency to ${request.requestedCurrency} was approved, effective from ${dateStr}.${input.adminNotes?.trim() ? ` Note: ${input.adminNotes.trim()}` : ""}`;
      } else {
        title = "Settlement currency request declined";
        body = `Your request to change settlement currency to ${request.requestedCurrency} was declined.${input.adminNotes?.trim() ? ` Reason: ${input.adminNotes.trim()}` : ""}`;
      }

      if (partnerUsers.length > 0) {
        await database.notification.createMany({
          data: partnerUsers.map((u) => ({
            recipientUserId: u.id,
            category: "FINANCE",
            priority: "HIGH",
            title,
            body,
            deepLink: "/partner/settings?tab=profile",
            sourceEntityType: "PARTNER_CURRENCY_REQUEST",
            sourceEntityId: randomUUID(),
          })),
        });

        if (mailDeliveryConfigured()) {
          for (const user of partnerUsers) {
            try {
              await database.outboundMail.create({
                data: await prepareLocalizedTransactionalEmail(
                  user.email,
                  user.id,
                  title,
                  body,
                  {},
                  new Date(Date.now() + 24 * 3600000),
                  {
                    ctaUrl: `${env.WEB_ORIGIN}/partner/settings?tab=profile`,
                    ctaLabel: "View Organization Settings",
                    badge: "CURRENCY APPROVAL",
                    businessCategory: "PARTNER",
                    details: [
                      {
                        label: "Status",
                        value: input.decision === "REJECT" ? "Declined" : "Approved",
                      },
                      { label: "Currency", value: request.requestedCurrency },
                      ...(input.decision === "APPROVE_SCHEDULED"
                        ? [
                            {
                              label: "Effective Date",
                              value: new Date(input.effectiveDate!).toISOString().slice(0, 10),
                            },
                          ]
                        : []),
                      ...(input.adminNotes?.trim()
                        ? [{ label: "Notes", value: input.adminNotes.trim() }]
                        : []),
                    ],
                  },
                ),
              });
            } catch {
              // Ignore outbound mail errors
            }
          }
        }
      }
    } catch {
      // Notification errors do not fail the decision
    }

    return updatedRequest;
  }

  async applyScheduledCurrencyNow(
    partnerCompanyId: string,
    adminUserId: string,
    input: { adminNotes?: string | null | undefined } = {},
  ) {
    const partner = await database.partnerCompany.findUnique({
      where: { id: partnerCompanyId },
      select: {
        id: true,
        legalName: true,
        displayName: true,
        preferredSettlementCurrency: true,
        scheduledSettlementCurrency: true,
        scheduledSettlementCurrencyEffectiveAt: true,
      },
    });

    if (!partner) {
      throw new PartnerCurrencyRequestValidationError("Partner company was not found.");
    }

    if (!partner.scheduledSettlementCurrency) {
      throw new PartnerCurrencyRequestValidationError("There is no scheduled currency transition for this partner.");
    }

    const newCurrency = partner.scheduledSettlementCurrency;
    const previousCurrency = partner.preferredSettlementCurrency || "USD";
    const now = new Date();

    const [updatedCompany] = await database.$transaction([
      database.partnerCompany.update({
        where: { id: partnerCompanyId },
        data: {
          preferredSettlementCurrency: newCurrency,
          scheduledSettlementCurrency: null,
          scheduledSettlementCurrencyEffectiveAt: null,
        },
      }),
      database.partnerCurrencyChangeRequest.updateMany({
        where: {
          partnerCompanyId,
          status: "APPROVED",
          appliedAt: null,
        },
        data: {
          appliedAt: now,
          adminNotes: input.adminNotes?.trim()
            ? input.adminNotes.trim()
            : "Scheduled transition applied immediately by platform administrator.",
        },
      }),
    ]);

    // Notify Partner Operators / Admins
    try {
      const partnerUsers = await permittedRecipients(database, await database.user.findMany({
        where: {
          partnerCompanyId,
          role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] },
        },
        select: { id: true, email: true },
      }), { platform: "partners.view", partner: "settings.view" }, null);

      const title = "Scheduled settlement currency applied immediately";
      const body = `Your scheduled currency change to ${newCurrency} was applied immediately by platform administration and is now active.${input.adminNotes?.trim() ? ` Note: ${input.adminNotes.trim()}` : ""}`;

      if (partnerUsers.length > 0) {
        await database.notification.createMany({
          data: partnerUsers.map((u) => ({
            recipientUserId: u.id,
            category: "FINANCE",
            priority: "HIGH",
            title,
            body,
            deepLink: "/partner/settings?tab=profile",
            sourceEntityType: "PARTNER_CURRENCY_REQUEST",
            sourceEntityId: randomUUID(),
          })),
        });

        if (mailDeliveryConfigured()) {
          for (const user of partnerUsers) {
            try {
              await database.outboundMail.create({
                data: await prepareLocalizedTransactionalEmail(
                  user.email,
                  user.id,
                  title,
                  body,
                  {},
                  new Date(Date.now() + 24 * 3600000),
                  {
                    ctaUrl: `${env.WEB_ORIGIN}/partner/settings?tab=profile`,
                    ctaLabel: "View Organization Settings",
                    badge: "CURRENCY APPLIED",
                    businessCategory: "PARTNER",
                    details: [
                      { label: "Active Currency", value: newCurrency },
                      { label: "Previous Currency", value: previousCurrency },
                      { label: "Status", value: "Effective Immediately" },
                      ...(input.adminNotes?.trim() ? [{ label: "Notes", value: input.adminNotes.trim() }] : []),
                    ],
                  },
                ),
              });
            } catch {
              // Ignore outbound mail errors
            }
          }
        }
      }
    } catch {
      // Notification errors do not fail the operation
    }

    return updatedCompany;
  }

  async cancelScheduledCurrency(
    partnerCompanyId: string,
    adminUserId: string,
    input: { adminNotes?: string | null | undefined } = {},
  ) {
    const partner = await database.partnerCompany.findUnique({
      where: { id: partnerCompanyId },
      select: {
        id: true,
        legalName: true,
        displayName: true,
        preferredSettlementCurrency: true,
        scheduledSettlementCurrency: true,
        scheduledSettlementCurrencyEffectiveAt: true,
      },
    });

    if (!partner) {
      throw new PartnerCurrencyRequestValidationError("Partner company was not found.");
    }

    if (!partner.scheduledSettlementCurrency) {
      throw new PartnerCurrencyRequestValidationError("There is no scheduled currency transition for this partner.");
    }

    const cancelledCurrency = partner.scheduledSettlementCurrency;
    const currentCurrency = partner.preferredSettlementCurrency || "USD";

    const [updatedCompany] = await database.$transaction([
      database.partnerCompany.update({
        where: { id: partnerCompanyId },
        data: {
          scheduledSettlementCurrency: null,
          scheduledSettlementCurrencyEffectiveAt: null,
        },
      }),
      database.partnerCurrencyChangeRequest.updateMany({
        where: {
          partnerCompanyId,
          status: "APPROVED",
          appliedAt: null,
        },
        data: {
          status: "CANCELLED",
          adminNotes: input.adminNotes?.trim()
            ? `Scheduled transition cancelled: ${input.adminNotes.trim()}`
            : "Scheduled transition cancelled by platform administrator.",
        },
      }),
    ]);

    // Notify Partner Operators / Admins
    try {
      const partnerUsers = await permittedRecipients(database, await database.user.findMany({
        where: {
          partnerCompanyId,
          role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] },
        },
        select: { id: true, email: true },
      }), { platform: "partners.view", partner: "settings.view" }, null);

      const title = "Scheduled currency change cancelled";
      const body = `The scheduled transition to ${cancelledCurrency} was cancelled by platform administration. Your active settlement currency remains ${currentCurrency}.${input.adminNotes?.trim() ? ` Reason: ${input.adminNotes.trim()}` : ""}`;

      if (partnerUsers.length > 0) {
        await database.notification.createMany({
          data: partnerUsers.map((u) => ({
            recipientUserId: u.id,
            category: "FINANCE",
            priority: "HIGH",
            title,
            body,
            deepLink: "/partner/settings?tab=profile",
            sourceEntityType: "PARTNER_CURRENCY_REQUEST",
            sourceEntityId: randomUUID(),
          })),
        });

        if (mailDeliveryConfigured()) {
          for (const user of partnerUsers) {
            try {
              await database.outboundMail.create({
                data: await prepareLocalizedTransactionalEmail(
                  user.email,
                  user.id,
                  title,
                  body,
                  {},
                  new Date(Date.now() + 24 * 3600000),
                  {
                    ctaUrl: `${env.WEB_ORIGIN}/partner/settings?tab=profile`,
                    ctaLabel: "View Organization Settings",
                    badge: "CURRENCY CANCELLED",
                    businessCategory: "PARTNER",
                    details: [
                      { label: "Cancelled Target", value: cancelledCurrency },
                      { label: "Active Currency", value: currentCurrency },
                      ...(input.adminNotes?.trim() ? [{ label: "Reason", value: input.adminNotes.trim() }] : []),
                    ],
                  },
                ),
              });
            } catch {
              // Ignore outbound mail errors
            }
          }
        }
      }
    } catch {
      // Notification errors do not fail the operation
    }

    return updatedCompany;
  }
}
