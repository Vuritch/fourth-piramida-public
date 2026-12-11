import { database } from "../../database.js";
import type { RegisterPartnerInput } from "./partner-registration.schemas.js";
import { assertPreferredCurrency } from "./partner-profile.validation.js";

export class PartnerRegistrationEmailInUseError extends Error {
  constructor(email: string) {
    super(`An account with the email "${email}" is already registered. Please sign in instead.`);
    this.name = "PartnerRegistrationEmailInUseError";
  }
}
export class PartnerProfileConflictError extends Error {
  constructor(message: string, readonly status = 409) { super(message); this.name = "PartnerProfileConflictError"; }
}

export type RegisteredPartnerView = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
  contactName: string;
  contactEmail: string;
  createdAt: string;
}>;

export class PartnerRegistrationService {
  constructor(
    private readonly hashPassword: (password: string) => Promise<string>,
  ) {}

  async register(input: RegisterPartnerInput): Promise<RegisteredPartnerView> {
    await assertPreferredCurrency(input.settlementCurrency);
    const normalizedEmail = input.contactEmail.toLowerCase().trim();

    const existingUser = await database.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existingUser) {
      throw new PartnerRegistrationEmailInUseError(normalizedEmail);
    }

    const passwordHash = await this.hashPassword(input.password);

    let registered: RegisteredPartnerView;
    try {
      registered = await database.$transaction(async (tx) => {
      // 1. Create Partner Company in PENDING_REVIEW state
      const company = await tx.partnerCompany.create({
        data: {
          legalName: input.legalName.trim(),
          displayName: input.displayName?.trim() || input.legalName.trim(),
          country: input.country ?? null,
          city: input.city ?? null,
          businessType: input.businessType ?? null,
          website: input.website ?? null,
          contactName: input.contactName.trim(),
          contactEmail: normalizedEmail,
          contactPhone: input.contactPhone ?? null,
          preferredSettlementCurrency: input.settlementCurrency ?? null,
          estimatedMonthlyVolume: input.estimatedMonthlyVolume ?? null,
          applicationNotes: input.notes ?? null,
          status: "PENDING_REVIEW",
        },
      });

      // 2. Create the Primary Partner Admin User linked to this company
      const user = await tx.user.create({
        data: {
          name: input.contactName.trim(),
          email: normalizedEmail,
          emailVerified: false,
          role: "PARTNER_ADMIN",
          partnerCompanyId: company.id,
        },
      });

      // 3. Create Credentials Account
      await tx.account.create({
        data: {
          accountId: user.id,
          providerId: "credential",
          userId: user.id,
          password: passwordHash,
        },
      });

      return {
        id: company.id,
        legalName: company.legalName,
        displayName: company.displayName,
        status: company.status,
        contactName: user.name,
        contactEmail: user.email,
        createdAt: company.createdAt.toISOString(),
      };
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw new PartnerRegistrationEmailInUseError(normalizedEmail);
      }
      throw error;
    }

    try {
      const admins = await database.user.findMany({ where: { role: "PLATFORM_ADMIN" }, select: { id: true } });
      await database.notification.createMany({ data: admins.map((admin) => ({
        recipientUserId: admin.id, category: "MESSAGE", priority: "HIGH",
        title: "New Partner Application Submitted",
        body: `${registered.displayName ?? registered.legalName} (${registered.contactName}) submitted an onboarding application for review.`,
        deepLink: `/partners/${registered.id}`,
        sourceEntityType: "partner_company", sourceEntityId: registered.id,
      })), skipDuplicates: true });
    } catch {
      // Staff can still find this application in the pending-review list.
    }
    return registered;
  }

  async completeProfile(
    userId: string,
    userEmail: string,
    currentUserName: string,
    input: import("./partner-registration.schemas.js").CompletePartnerProfileInput,
  ): Promise<RegisteredPartnerView> {
    await assertPreferredCurrency(input.settlementCurrency);
    const contactName = input.contactName?.trim() || currentUserName || "Partner Administrator";

    const registered = await database.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, partnerCompanyId: true, role: true, emailVerified: true },
      });

      if (!existingUser) {
        throw new PartnerProfileConflictError("User account not found.", 404);
      }
      if (existingUser.role === "PLATFORM_ADMIN" || existingUser.role === "PLATFORM_STAFF" || existingUser.role === "PARTNER_STAFF") throw new PartnerProfileConflictError("Platform administrators cannot complete a partner agency profile.", 403);
      if (!existingUser.emailVerified) throw new PartnerProfileConflictError("Verify your email before completing your partner agency profile.", 403);

      if (existingUser.partnerCompanyId) {
        throw new PartnerProfileConflictError("A partner agency profile has already been completed for this account.");
      }
      const locked = await tx.user.updateMany({ where: { id: userId, partnerCompanyId: null, role: null, emailVerified: true }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new PartnerProfileConflictError("This account changed. Reload your partner profile.");

      const company = await tx.partnerCompany.create({
        data: {
          legalName: input.legalName.trim(),
          displayName: input.displayName?.trim() || input.legalName.trim(),
          country: input.country ?? null,
          city: input.city ?? null,
          businessType: input.businessType ?? null,
          website: input.website ?? null,
          contactName,
          contactEmail: userEmail,
          contactPhone: input.contactPhone ?? null,
          preferredSettlementCurrency: input.settlementCurrency ?? null,
          estimatedMonthlyVolume: input.estimatedMonthlyVolume ?? null,
          applicationNotes: input.notes ?? null,
          status: "PENDING_REVIEW",
        },
      });

      await tx.user.update({
        where: { id: userId },
        data: {
          name: contactName,
          role: "PARTNER_ADMIN",
          partnerCompanyId: company.id,
        },
      });

      return {
        id: company.id,
        legalName: company.legalName,
        displayName: company.displayName,
        status: company.status,
        contactName,
        contactEmail: userEmail,
        createdAt: company.createdAt.toISOString(),
      };
    });

    try {
      const admins = await database.user.findMany({ where: { role: "PLATFORM_ADMIN" }, select: { id: true } });
      await database.notification.createMany({
        data: admins.map((admin) => ({
          recipientUserId: admin.id,
          category: "MESSAGE",
          priority: "HIGH",
          title: "New Partner Application Submitted",
          body: `${registered.displayName ?? registered.legalName} (${registered.contactName}) completed onboarding for review.`,
          deepLink: `/partners/${registered.id}`,
          sourceEntityType: "partner_company",
          sourceEntityId: registered.id,
        })),
        skipDuplicates: true,
      });
    } catch {
      // Staff can still review in pending list.
    }

    return registered;
  }
}
