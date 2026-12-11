import { Router } from "express";

import { auth } from "../../auth.js";
import { consumeAuthRateLimit } from "../../auth-rate-limit.js";
import { env } from "../../env.js";
import { mailDeliveryConfigured } from "../../mail.js";
import { requireAuthenticated, type RequestSession } from "../../authorization.js";
import { completePartnerProfileSchema, registerPartnerSchema } from "./partner-registration.schemas.js";
import {
  PartnerRegistrationEmailInUseError,
  PartnerRegistrationService,
  PartnerProfileConflictError,
} from "./partner-registration.service.js";

const service = new PartnerRegistrationService(async (password) => {
  const context = await auth.$context;
  return context.password.hash(password);
});

export const partnerRegistrationRoutes = Router();

partnerRegistrationRoutes.post("/complete-profile", requireAuthenticated, async (request, response, next) => {
  try {
    const authSession = response.locals["authSession"] as RequestSession | undefined;
    if (!authSession) {
      response.status(401).json({
        error: "UNAUTHENTICATED",
        message: "Authentication is required.",
      });
      return;
    }

    if (authSession.user.partnerCompanyId) {
      response.status(400).json({
        error: "ALREADY_COMPLETED",
        message: "Partner profile has already been completed for this account.",
      });
      return;
    }

    const parsed = completePartnerProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The partner profile submission is invalid.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const partner = await service.completeProfile(
      authSession.user.id,
      authSession.user.email,
      authSession.user.name,
      parsed.data,
    );

    response.status(201).json({
      data: partner,
    });
  } catch (error) {
    if (error instanceof PartnerProfileConflictError) { response.status(error.status).json({ error: "PROFILE_CONFLICT", message: error.message }); return; }
    next(error);
  }
});

partnerRegistrationRoutes.post("/", async (request, response, next) => {
  try {
    const limit = await consumeAuthRateLimit(`partner-registration:${request.ip ?? request.socket.remoteAddress ?? "unknown"}`,
      { window: 3600, max: 10 });
    if (!limit.allowed) {
      response.setHeader("retry-after", String(limit.retryAfter ?? 3600));
      response.status(429).json({ error: "RATE_LIMITED", message: "Too many registration attempts. Try again later." });
      return;
    }
    const parsed = registerPartnerSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The partner registration submission is invalid.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const partner = await service.register(parsed.data);

    let verificationEmailSent = false;
    if (mailDeliveryConfigured()) {
      try {
        await auth.api.sendVerificationEmail({ body: { email: partner.contactEmail,
          callbackURL: new URL("/login?verified=1", env.WEB_ORIGIN).toString() } });
        verificationEmailSent = true;
      } catch (error) {
        console.error(JSON.stringify({ level: "error", event: "registration_verification_email_failed",
          errorName: error instanceof Error ? error.name : "UnknownError" }));
      }
    }

    response.status(201).json({
      data: { ...partner, verificationEmailSent },
    });
  } catch (error) {
    if (error instanceof PartnerRegistrationEmailInUseError) {
      response.status(409).json({
        error: "EMAIL_ALREADY_EXISTS",
        message: error.message,
      });
      return;
    }

    next(error);
  }
});
