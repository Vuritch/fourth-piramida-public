import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import { prismaAdapter } from "better-auth/adapters/prisma";

import { database } from "./database.js";
import { env } from "./env.js";
import { sendLocalizedTransactionalEmail } from "./modules/localization/localized-email.js";
import { consumeAuthRateLimit } from "./auth-rate-limit.js";

type CreateAuthOptions = Readonly<{
  allowSignUp?: boolean;
}>;

export function createAuth({
  allowSignUp = false,
}: CreateAuthOptions = {}) {
  return betterAuth({
    appName: "Fourth Piramida",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.WEB_ORIGIN],
    session: {
      freshAge: 0,
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: {
        enabled: false,
      },
    },
    plugins: [twoFactor({ issuer: "Fourth Piramida", accountLockout: { enabled: true, maxFailedAttempts: 5, durationSeconds: 900 } })],
    databaseHooks: {
      account: { update: { after: async (account, context) => {
        if (account.userId && ["/change-password", "/reset-password"].includes(context?.path ?? "")) {
          await database.user.updateMany({ where: { id: account.userId, mustChangePassword: true }, data: { mustChangePassword: false } });
        }
      } } },
      session: { create: { before: async (session, context) => {
        // The plugin challenges credential sign-ins. Platform accounts use
        // that flow so a social provider cannot bypass their second factor.
        const user = await database.user.findUnique({ where: { id: session.userId }, select: { role: true, suspendedAt: true, accessExpiresAt: true } });
        if (user?.suspendedAt || user?.accessExpiresAt && user.accessExpiresAt <= new Date()) return false;
        if ((user?.role === "PLATFORM_ADMIN" || user?.role === "PLATFORM_STAFF") && context?.path &&
          (context.path.startsWith("/callback/") || context.path.startsWith("/oauth2/callback/"))) return false;
        return { data: session };
      } } },
    },
    rateLimit: {
      enabled: true,
      customStorage: { consume: consumeAuthRateLimit },
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/request-password-reset": { window: 3600, max: 5 },
        "/send-verification-email": { window: 3600, max: 5 },
      },
    },
    database: prismaAdapter(database, {
      provider: "postgresql",
    }),
    socialProviders: {
      ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              prompt: "select_account",
            },
          }
        : {}),
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: !allowSignUp,
      autoSignIn: false,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        // Shared across the standard endpoint and server-side recovery route.
        // A suppressed email keeps Better Auth's generic successful response
        // and never locks the account or changes its existing sessions.
        const limit = await consumeAuthRateLimit(`pwd-reset-account:${user.email.trim().toLowerCase()}`,
          { window: 3600, max: 5 });
        if (!limit.allowed) return;
        await sendLocalizedTransactionalEmail(
          user.email,
          user.id,
          "Reset your Fourth Piramida password",
          "Use this link to reset your password. It expires in one hour.\n\n{url}\n\nIf you did not request this, you can ignore this email.",
          { url },
          { ctaUrl: url, ctaLabel: "Reset Password", badge: "SECURITY", classification: "SECURITY" },
        );
      },
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    emailVerification: {
      sendOnSignIn: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendLocalizedTransactionalEmail(
          user.email,
          user.id,
          "Verify your Fourth Piramida email",
          "Confirm that this email address belongs to you.\n\n{url}\n\nIf you did not request this, you can ignore this email.",
          { url },
          { ctaUrl: url, ctaLabel: "Verify Email", badge: "VERIFICATION", classification: "SECURITY" },
        );
      },
    },
    user: {
      additionalFields: {
        role: {
          type: ["PLATFORM_ADMIN", "PARTNER_ADMIN", "PLATFORM_STAFF", "PARTNER_STAFF"],
          required: false,
          input: false,
        },
        partnerCompanyId: {
          type: "string",
          required: false,
          input: false,
        },
      },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
      database: {
        generateId: false,
      },
    },
  });
}

export const auth = createAuth();
