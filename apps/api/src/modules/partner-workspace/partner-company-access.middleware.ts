import type {
  RequestHandler,
} from "express";

import type {
  RequestSession,
} from "../../authorization.js";

import {
  type PartnerCompanyAccessService,
  PartnerCompanyAccessNotFoundError,
  PartnerCompanyAccessNotLinkedError,
  PartnerCompanyOperationalBlockedError,
  PartnerCompanyWorkspaceBlockedError,
} from "./partner-company-access.service.js";

function sendAccessError(
  error: unknown,
  response: Parameters<RequestHandler>[1],
): boolean {
  if (error instanceof PartnerCompanyAccessNotLinkedError) {
    response.status(403).json({
      error: "PARTNER_COMPANY_NOT_LINKED",
      message: error.message,
    });
    return true;
  }

  if (error instanceof PartnerCompanyAccessNotFoundError) {
    response.status(404).json({
      error: "PARTNER_COMPANY_NOT_FOUND",
      message: error.message,
    });
    return true;
  }

  if (error instanceof PartnerCompanyWorkspaceBlockedError) {
    response.status(403).json({
      error: "PARTNER_WORKSPACE_BLOCKED",
      status: error.status,
      message: error.message,
    });
    return true;
  }

  if (error instanceof PartnerCompanyOperationalBlockedError) {
    response.status(403).json({
      error: "PARTNER_OPERATIONAL_ACCESS_BLOCKED",
      status: error.status,
      message: error.message,
    });
    return true;
  }

  return false;
}

export function requirePartnerWorkspaceAccess(
  service: PartnerCompanyAccessService,
): RequestHandler {
  return async (_request, response, next) => {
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
      response.locals["partnerAccess"] =
        await service.assertWorkspaceAccess(
          authSession.user.partnerCompanyId,
        );

      next();
    } catch (error) {
      if (sendAccessError(error, response)) {
        return;
      }

      next(error);
    }
  };
}

export function requirePartnerOperationalAccess(
  service: PartnerCompanyAccessService,
): RequestHandler {
  return async (_request, response, next) => {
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
      response.locals["partnerAccess"] =
        await service.assertOperationalAccess(
          authSession.user.partnerCompanyId,
        );

      next();
    } catch (error) {
      if (sendAccessError(error, response)) {
        return;
      }

      next(error);
    }
  };
}
