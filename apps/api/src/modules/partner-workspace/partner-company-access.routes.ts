import { Router } from "express";

import {
  requireRole,
  type RequestSession,
} from "../../authorization.js";

import {
  requirePartnerOperationalAccess,
} from "./partner-company-access.middleware.js";
import {
  PartnerCompanyAccessNotFoundError,
  PartnerCompanyAccessNotLinkedError,
  PartnerCompanyAccessService,
} from "./partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "./prisma-partner-company-context.repository.js";

const repository = new PrismaPartnerCompanyContextRepository();
const service = new PartnerCompanyAccessService(repository);

export const partnerCompanyAccessRoutes = Router();

partnerCompanyAccessRoutes.use(requireRole("PARTNER_ADMIN"));

partnerCompanyAccessRoutes.get("/", async (_request, response, next) => {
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
    const access = await service.getAccess(
      authSession.user.partnerCompanyId,
    );

    response.status(200).json({
      data: access,
    });
  } catch (error) {
    if (error instanceof PartnerCompanyAccessNotLinkedError) {
      response.status(403).json({
        error: "PARTNER_COMPANY_NOT_LINKED",
        message: error.message,
      });
      return;
    }

    if (error instanceof PartnerCompanyAccessNotFoundError) {
      response.status(404).json({
        error: "PARTNER_COMPANY_NOT_FOUND",
        message: error.message,
      });
      return;
    }

    next(error);
  }
});

partnerCompanyAccessRoutes.get(
  "/operational",
  requirePartnerOperationalAccess(service),
  (_request, response) => {
    response.status(200).json({
      data: {
        allowed: true,
      },
    });
  },
);
