import { Router } from "express";
import { requireAuthenticated, type RequestSession } from "../../authorization.js";
import { env } from "../../env.js";

export const securityPolicyRoutes = Router();
securityPolicyRoutes.use(requireAuthenticated);
securityPolicyRoutes.get("/", (_request, response) => {
  const session = response.locals["authSession"] as NonNullable<RequestSession>;
  response.json({ data: { platformMfaRequired: env.REQUIRE_PLATFORM_MFA === "true",
    twoFactorEnabled: session.user.twoFactorEnabled } });
});
