import { Router, type Response } from "express";

import {
  requireRole,
  type RequestSession,
} from "../../authorization.js";
import { env } from "../../env.js";
import { mailDeliveryConfigured } from "../../mail.js";
import { prepareLocalizedTransactionalEmail } from "../localization/localized-email.js";

import { PrismaPartnerInvitationRepository } from "./prisma-partner-invitation.repository.js";
import {
  createPartnerInvitationSchema,
  partnerInvitationIdSchema,
} from "./partner-invitation.schemas.js";
import {
  PartnerInvitationAlreadyPendingError,
  PartnerInvitationExistingUserError,
  PartnerInvitationNotFoundError,
  PartnerInvitationPartnerNotFoundError,
  PartnerInvitationPartnerStateError,
  PartnerInvitationService,
  PartnerInvitationStateError,
} from "./partner-invitation.service.js";
import { partnerIdSchema } from "./partner.schemas.js";

const repository = new PrismaPartnerInvitationRepository();
const service = new PartnerInvitationService(repository);

export const partnerInvitationRoutes = Router({
  mergeParams: true,
});

partnerInvitationRoutes.use(requireRole("PLATFORM_ADMIN"));

function readMergedRouteParam(
  params: unknown,
  key: "partnerId" | "invitationId",
): string | undefined {
  if (!params || typeof params !== "object") {
    return undefined;
  }

  const value = (params as Record<string, unknown>)[key];

  return typeof value === "string" ? value : undefined;
}

function sendDomainError(
  error: unknown,
  response: Response,
): boolean {
  if (
    error instanceof PartnerInvitationPartnerNotFoundError ||
    error instanceof PartnerInvitationNotFoundError
  ) {
    response.status(404).json({
      error: "NOT_FOUND",
      message: error.message,
    });
    return true;
  }

  if (
    error instanceof PartnerInvitationPartnerStateError ||
    error instanceof PartnerInvitationExistingUserError ||
    error instanceof PartnerInvitationAlreadyPendingError ||
    error instanceof PartnerInvitationStateError
  ) {
    response.status(409).json({
      error: "INVITATION_CONFLICT",
      message: error.message,
    });
    return true;
  }

  return false;
}

partnerInvitationRoutes.get("/", async (request, response, next) => {
  const partnerId = partnerIdSchema.safeParse(
    readMergedRouteParam(request.params, "partnerId"),
  );

  if (!partnerId.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "The partner id is invalid.",
    });
    return;
  }

  try {
    const invitations = await service.list(partnerId.data);

    response.status(200).json({
      data: invitations,
    });
  } catch (error) {
    if (sendDomainError(error, response)) {
      return;
    }

    next(error);
  }
});

partnerInvitationRoutes.post("/", async (request, response, next) => {
  const partnerId = partnerIdSchema.safeParse(
    readMergedRouteParam(request.params, "partnerId"),
  );
  const parsed = createPartnerInvitationSchema.safeParse(request.body);

  if (!partnerId.success || !parsed.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "The partner invitation payload is invalid.",
      issues: parsed.success
        ? []
        : parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
    });
    return;
  }

  const authSession = response.locals["authSession"] as RequestSession;

  if (!authSession) {
    response.status(401).json({
      error: "UNAUTHENTICATED",
      message: "Authentication is required.",
    });
    return;
  }

  try {
    const created = await service.create(partnerId.data, {
      email: parsed.data.email,
      name: parsed.data.name,
      createdByUserId: authSession.user.id,
      resend: parsed.data.resend,
      ...(mailDeliveryConfigured() ? { prepareMail: async (token: string, email: string, expiresAt: Date) => {
        const url = new URL("/accept-invitation", env.WEB_ORIGIN); url.searchParams.set("token", token);
        return prepareLocalizedTransactionalEmail(
          email,
          null,
          "Fourth Piramida Partner invitation",
          "You have been invited to manage your company's Fourth Piramida Partner account.\n\n{url}\n\nThis invitation expires in seven days.",
          { url: url.toString() },
          expiresAt,
          { ctaUrl: url.toString(), ctaLabel: "Accept Partner Invitation", badge: "PARTNER INVITATION", classification: "SECURITY" },
        );
      } } : {}),
    });

    const inviteUrl = new URL(
      "/accept-invitation",
      env.WEB_ORIGIN,
    );

    inviteUrl.searchParams.set("token", created.token);

    response.status(201).json({
      data: created.invitation,
      inviteUrl: inviteUrl.toString(),
      emailQueued: mailDeliveryConfigured(),
    });
  } catch (error) {
    if (sendDomainError(error, response)) {
      return;
    }

    next(error);
  }
});

partnerInvitationRoutes.post(
  "/:invitationId/revoke",
  async (request, response, next) => {
    const partnerId = partnerIdSchema.safeParse(
      readMergedRouteParam(request.params, "partnerId"),
    );
    const invitationId = partnerInvitationIdSchema.safeParse(
      readMergedRouteParam(request.params, "invitationId"),
    );

    if (!partnerId.success || !invitationId.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The partner or invitation id is invalid.",
      });
      return;
    }

    try {
      const invitation = await service.revoke(
        partnerId.data,
        invitationId.data,
      );

      response.status(200).json({
        data: invitation,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);
