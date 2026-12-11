import { Router, type Response } from "express";

import { auth } from "../../auth.js";
import { env } from "../../env.js";
import { mailDeliveryConfigured } from "../../mail.js";

import { PrismaPartnerInvitationAcceptanceRepository } from "./prisma-partner-invitation-acceptance.repository.js";
import {
  acceptPartnerInvitationSchema,
  inspectPartnerInvitationSchema,
} from "./partner-invitation-acceptance.schemas.js";
import {
  InvitationExpiredError,
  InvitationNotFoundError,
  InvitationPartnerUnavailableError,
  InvitationUnavailableError,
  InvitationUserExistsError,
  PartnerInvitationAcceptanceService,
} from "./partner-invitation-acceptance.service.js";

const repository =
  new PrismaPartnerInvitationAcceptanceRepository();

const service = new PartnerInvitationAcceptanceService(
  repository,
  async (password) => {
    const context = await auth.$context;
    return context.password.hash(password);
  },
);

export const partnerInvitationPublicRoutes = Router();

function sendDomainError(
  error: unknown,
  response: Response,
): boolean {
  if (error instanceof InvitationNotFoundError) {
    response.status(404).json({
      error: "INVITATION_NOT_FOUND",
      message: error.message,
    });
    return true;
  }

  if (error instanceof InvitationExpiredError) {
    response.status(410).json({
      error: "INVITATION_EXPIRED",
      message: error.message,
    });
    return true;
  }

  if (
    error instanceof InvitationUnavailableError ||
    error instanceof InvitationPartnerUnavailableError ||
    error instanceof InvitationUserExistsError
  ) {
    response.status(409).json({
      error: "INVITATION_UNAVAILABLE",
      message: error.message,
    });
    return true;
  }

  return false;
}

partnerInvitationPublicRoutes.get(
  "/acceptance",
  async (request, response, next) => {
    const parsed = inspectPartnerInvitationSchema.safeParse({
      token:
        typeof request.query["token"] === "string"
          ? request.query["token"]
          : "",
    });

    if (!parsed.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The invitation token is invalid.",
      });
      return;
    }

    try {
      const invitation = await service.inspect(parsed.data.token);

      response.status(200).json({
        data: {
          email: invitation.email,
          name: invitation.name,
          expiresAt: invitation.expiresAt.toISOString(),
          partnerCompany: invitation.partnerCompany,
        },
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

partnerInvitationPublicRoutes.post(
  "/accept",
  async (request, response, next) => {
    const parsed = acceptPartnerInvitationSchema.safeParse(
      request.body,
    );

    if (!parsed.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The invitation acceptance details are invalid.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    try {
      const user = await service.accept(
        parsed.data.token,
        parsed.data.password,
      );

      let verificationEmailSent = false;
      if (mailDeliveryConfigured()) {
        try {
          await auth.api.sendVerificationEmail({
            body: {
              email: user.email,
              callbackURL: new URL("/login?verified=1", env.WEB_ORIGIN).toString(),
            },
          });
          verificationEmailSent = true;
        } catch (error) {
          console.error(JSON.stringify({
            level: "error",
            event: "invitation_verification_email_failed",
            errorName: error instanceof Error ? error.name : "UnknownError",
          }));
        }
      }

      response.status(201).json({
        data: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: "PARTNER_ADMIN",
          partnerCompanyId: user.partnerCompanyId,
          verificationEmailSent,
        },
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);
