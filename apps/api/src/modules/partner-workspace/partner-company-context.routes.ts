import { Router } from "express";
import * as z from "zod";
import { database } from "../../database.js";
import { websiteSchema } from "../partners/partner-profile.validation.js";

import {
  requireRole,
  type RequestSession,
} from "../../authorization.js";

import { PrismaPartnerCompanyContextRepository } from "./prisma-partner-company-context.repository.js";
import { requirePartnerWorkspaceAccess } from "./partner-company-access.middleware.js";
import { PartnerCompanyAccessService, PartnerCompanyWorkspaceBlockedError } from "./partner-company-access.service.js";
import {
  PartnerCompanyContextNotFoundError,
  PartnerCompanyContextNotLinkedError,
  PartnerCompanyContextService,
  PartnerCompanyProfileConflictError,
  PartnerCurrencyDirectChangeRestrictedError,
} from "./partner-company-context.service.js";
import {
  PartnerCurrencyRequestService,
  PartnerCurrencyRequestValidationError,
} from "../partners/partner-currency-request.service.js";

const repository = new PrismaPartnerCompanyContextRepository();
const service = new PartnerCompanyContextService(repository);
const access = new PartnerCompanyAccessService(repository);
const currencyRequestService = new PartnerCurrencyRequestService();

export const partnerCompanyContextRoutes = Router();

partnerCompanyContextRoutes.use(requireRole("PARTNER_ADMIN"));

partnerCompanyContextRoutes.get("/settlement-currencies", async (_request, response, next) => {
  try {
    response.json({
      data: await database.settlementCurrency.findMany({
        where: { isEnabled: true },
        select: { code: true, displayName: true, isEnabled: true },
        orderBy: { code: "asc" },
      }),
    });
  } catch (error) {
    next(error);
  }
});

partnerCompanyContextRoutes.get("/currency-requests", async (_request, response, next) => {
  const authSession = response.locals["authSession"] as RequestSession | undefined;
  if (!authSession?.user.partnerCompanyId) {
    response.status(403).json({ error: "PARTNER_COMPANY_NOT_LINKED", message: "Account is not linked to a company." });
    return;
  }

  try {
    const list = await currencyRequestService.listRequests(authSession.user.partnerCompanyId);
    response.status(200).json({ data: list });
  } catch (error) {
    next(error);
  }
});

partnerCompanyContextRoutes.post("/currency-requests", requirePartnerWorkspaceAccess(access), async (request, response, next) => {
  const authSession = response.locals["authSession"] as RequestSession | undefined;
  if (!authSession?.user.partnerCompanyId) {
    response.status(403).json({ error: "PARTNER_COMPANY_NOT_LINKED", message: "Account is not linked to a company." });
    return;
  }

  const parsed = z.object({
    requestedCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
    partnerNotes: z.string().trim().max(1000).nullable().optional(),
  }).strict().safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "Invalid currency request payload.",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  try {
    const created = await currencyRequestService.submitRequest(
      authSession.user.partnerCompanyId,
      authSession.user.id,
      parsed.data,
    );
    response.status(201).json({ data: created });
  } catch (error) {
    if (error instanceof PartnerCurrencyRequestValidationError) {
      response.status(400).json({ error: "CURRENCY_REQUEST_ERROR", message: error.message });
      return;
    }
    next(error);
  }
});

partnerCompanyContextRoutes.post("/currency-requests/:requestId/cancel", requirePartnerWorkspaceAccess(access), async (request, response, next) => {
  const authSession = response.locals["authSession"] as RequestSession | undefined;
  if (!authSession?.user.partnerCompanyId) {
    response.status(403).json({ error: "PARTNER_COMPANY_NOT_LINKED", message: "Account is not linked to a company." });
    return;
  }

  const requestId = String(request.params["requestId"]);
  try {
    const cancelled = await currencyRequestService.cancelRequest(
      authSession.user.partnerCompanyId,
      requestId,
      authSession.user.id,
    );
    response.status(200).json({ data: cancelled });
  } catch (error) {
    if (error instanceof PartnerCurrencyRequestValidationError) {
      response.status(400).json({ error: "CURRENCY_REQUEST_ERROR", message: error.message });
      return;
    }
    next(error);
  }
});

partnerCompanyContextRoutes.get("/", async (_request, response, next) => {
  const authSession = response.locals["authSession"] as
    | RequestSession
    | undefined;

  if (!authSession) {
    response.status(401).json({
      error: "UNAUTHENTICATED",
      message: "Authentication is required.",
    });
    return;
  }

  try {
    const company = await service.getOwnCompany(
      authSession.user.partnerCompanyId,
    );

    response.status(200).json({
      data: company,
    });
  } catch (error) {
    if (error instanceof PartnerCompanyContextNotLinkedError) {
      response.status(403).json({
        error: "PARTNER_COMPANY_NOT_LINKED",
        message: error.message,
      });
      return;
    }

    if (error instanceof PartnerCompanyContextNotFoundError) {
      response.status(404).json({
        error: "PARTNER_COMPANY_NOT_FOUND",
        message: error.message,
      });
      return;
    }

    next(error);
  }
});

partnerCompanyContextRoutes.patch("/", requirePartnerWorkspaceAccess(access), async (request, response, next) => {
  const authSession = response.locals["authSession"] as
    | RequestSession
    | undefined;

  if (!authSession) {
    response.status(401).json({
      error: "UNAUTHENTICATED",
      message: "Authentication is required.",
    });
    return;
  }

  const parsed = z.object({
    expectedUpdatedAt: z.string().datetime().optional(),
    displayName: z.string().trim().min(2).max(200).nullable().optional(),
    country: z.string().trim().max(100).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    businessType: z.string().trim().max(100).nullable().optional(),
    website: websiteSchema.nullable().optional(),
    contactName: z.string().trim().max(200).nullable().optional(),
    contactPhone: z.string().trim().max(50).nullable().optional(),
    preferredSettlementCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).nullable().optional(),
  }).strict().safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The company profile is invalid.",
      issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) });
    return;
  }

  try {
    const updated = await service.updateOwnProfile(
      authSession.user.partnerCompanyId,
      parsed.data,
    );

    response.status(200).json({
      data: updated,
    });
  } catch (error) {
    if (error instanceof PartnerCurrencyDirectChangeRestrictedError) {
      response.status(400).json({ error: "CURRENCY_CHANGE_RESTRICTED", message: error.message });
      return;
    }
    if (error instanceof PartnerCompanyProfileConflictError) { response.status(409).json({ error: "PROFILE_CONFLICT", message: error.message }); return; }
    if (error instanceof PartnerCompanyWorkspaceBlockedError) {
      response.status(403).json({ error: "PARTNER_WORKSPACE_BLOCKED", status: error.status, message: error.message });
      return;
    }
    if (error instanceof PartnerCompanyContextNotLinkedError) {
      response.status(403).json({
        error: "PARTNER_COMPANY_NOT_LINKED",
        message: error.message,
      });
      return;
    }

    if (error instanceof PartnerCompanyContextNotFoundError) {
      response.status(404).json({
        error: "PARTNER_COMPANY_NOT_FOUND",
        message: error.message,
      });
      return;
    }

    next(error);
  }
});
