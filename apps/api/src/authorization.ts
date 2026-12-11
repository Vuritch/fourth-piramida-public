import type { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";

import { auth } from "./auth.js";
import { env } from "./env.js";
import { auditActorContext } from "./modules/audit/audit-recording.js";
import { isStaff, type AccessContext } from "@fourth-piramida/access";

export const applicationRoles = [
  "PLATFORM_ADMIN",
  "PARTNER_ADMIN",
  "PLATFORM_STAFF",
  "PARTNER_STAFF",
] as const;

export type ApplicationRole = (typeof applicationRoles)[number];

export type RequestSession = Awaited<
  ReturnType<typeof auth.api.getSession>
>;

export async function resolveRequestSession(
  request: Request,
): Promise<RequestSession> {
  const req = request as unknown as { _authSessionPromise?: Promise<RequestSession> };
  if (req._authSessionPromise) {
    return req._authSessionPromise;
  }
  if (!request.headers?.cookie && !request.headers?.authorization) {
    return null;
  }
  const promise = auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });
  req._authSessionPromise = promise;
  return promise;
}

export async function requireAuthenticated(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = (response.locals["authSession"] as RequestSession | undefined) ?? await resolveRequestSession(request);

    if (!session) {
      response.status(401).json({
        error: "UNAUTHENTICATED",
        message: "Authentication is required.",
      });
      return;
    }

    response.locals["authSession"] = session;
    auditActorContext.run({ actorId: session.user.id, requestId: response.locals["requestId"] ?? null, name: session.user.name ?? null, role: session.user.role ?? null }, next);
  } catch (error) {
    next(error);
  }
}

export function requireRole(
  ...allowedRoles: readonly ApplicationRole[]
) {
  return async function roleAuthorizationMiddleware(
    request: Request,
    response: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const session = (response.locals["authSession"] as RequestSession | undefined) ?? await resolveRequestSession(request);

      if (!session) {
        response.status(401).json({
          error: "UNAUTHENTICATED",
          message: "Authentication is required.",
        });
        return;
      }

      const role = session.user.role;

      if (
        role !== "PLATFORM_ADMIN" &&
        role !== "PARTNER_ADMIN" && !isStaff(role)
      ) {
        response.status(403).json({
          error: "ROLE_REQUIRED",
          message: "This account has not been assigned an application role.",
        });
        return;
      }

      const access = response.locals["accessContext"] as AccessContext | undefined;
      const staffWorkspaceAllowed = access && !access.owner && access.userId === session.user.id &&
        allowedRoles.includes(access.workspace === "PLATFORM" ? "PLATFORM_ADMIN" : "PARTNER_ADMIN");
      if (!allowedRoles.includes(role as ApplicationRole) && !staffWorkspaceAllowed) {
        response.status(403).json({
          error: "FORBIDDEN",
          message: "You do not have access to this resource.",
        });
        return;
      }

      response.locals["authSession"] = session;
      if ((role === "PLATFORM_ADMIN" || role === "PLATFORM_STAFF") && env.REQUIRE_PLATFORM_MFA === "true" && !session.user.twoFactorEnabled) {
        response.status(403).json({ error: "MFA_REQUIRED", message: "Set up two-factor authentication before opening the Platform workspace." });
        return;
      }
      auditActorContext.run({ actorId: session.user.id, requestId: response.locals["requestId"] ?? null, name: session.user.name ?? null, role: session.user.role ?? null }, next);
    } catch (error) {
      next(error);
    }
  };
}
