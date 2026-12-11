import { Router } from "express";
import { z } from "zod";

import { auth } from "../../auth.js";
import { consumeAuthRateLimit } from "../../auth-rate-limit.js";
import { env } from "../../env.js";

const requestPasswordResetSchema = z.object({
  email: z.string().trim().email(),
});

export const authRecoveryRoutes = Router();

authRecoveryRoutes.post("/request-password-reset", async (request, response, next) => {
  try {
    const clientIp = request.ip ?? request.socket.remoteAddress ?? "unknown";
    const limit = await consumeAuthRateLimit(`pwd-reset:${clientIp}`, { window: 3600, max: 10 });
    if (!limit.allowed) {
      response.setHeader("retry-after", String(limit.retryAfter ?? 3600));
      response.status(429).json({
        error: "RATE_LIMITED",
        message: "Too many password reset requests. Please try again later.",
      });
      return;
    }

    const parsed = requestPasswordResetSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Please provide a valid email address.",
      });
      return;
    }

    const normalizedEmail = parsed.data.email.toLowerCase().trim();

    // Better Auth returns the same result for registered and unknown emails.
    // Both recovery entry points share the account quota in sendResetPassword.
    await auth.api.requestPasswordReset({
      body: {
        email: normalizedEmail,
        redirectTo: `${env.WEB_ORIGIN}/reset-password`,
      },
    });

    response.json({
      data: {
        status: true,
        message: "If an account exists for this email address, a password reset link has been dispatched. The link expires in 60 minutes.",
      },
    });
  } catch (error) {
    next(error);
  }
});
