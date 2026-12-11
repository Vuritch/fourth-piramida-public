import { pipeline } from "node:stream/promises";
import { LedgerConflictError } from "./modules/finance/ledger-posting.js";
import { partnerWalletRoutes, platformWalletRoutes } from "./modules/wallet/wallet.routes.js";
import { WalletError } from "./modules/wallet/wallet-core.js";
import { randomUUID } from "node:crypto";
import { accessGateway } from "./modules/access/access.middleware.js";
import { AccessError } from "./modules/access/access.service.js";
import { accessContextRoutes, staffPasswordRoutes, managementRoutes, publicStaffInvitationRoutes, bookingAssignmentRoutes } from "./modules/access/access.routes.js";
import { financialPeriodConflict } from "./financial-period-error.js";
import { ConcurrentMutationError } from "./mutation-context.js";
import { enforceMutationOrigin } from "./mutation-origin.js";
import { serviceState } from "./service-state.js";
import { database } from "./database.js";
import { DocumentStorageNotFoundError, DocumentStorageUnavailableError } from "./modules/bookings/booking-document-storage.js";
import { StorageCapacityError } from "./storage/storage-accounting.js";
import { AvailabilityConflictError } from "./modules/catalog/product-availability.service.js";
import { PartnerProfileValidationError } from "./modules/partners/partner-profile.validation.js";
import { requestMetrics } from "./request-metrics.js";
import { requestRateLimit } from "./request-rate-limit.js";
import { processMetrics } from "./process-metrics.js";
import { databaseConcurrencyConflict, operationalError, temporaryDatabaseFailure } from "./operational-error.js";

import { partnerRoutes } from "./modules/partners/partner.routes.js";
import { partnerInvitationRoutes } from "./modules/partners/partner-invitation.routes.js";
import { partnerOperatorRoutes } from "./modules/partners/partner-operator.routes.js";
import { partnerInvitationPublicRoutes } from "./modules/partners/partner-invitation-public.routes.js";
import { partnerRegistrationRoutes } from "./modules/partners/partner-registration.routes.js";
import { authRecoveryRoutes } from "./modules/auth/auth-recovery.routes.js";
import { partnerCompanyContextRoutes } from "./modules/partner-workspace/partner-company-context.routes.js";
import { partnerCompanyAccessRoutes } from "./modules/partner-workspace/partner-company-access.routes.js";
import { productCatalogRoutes } from "./modules/catalog/product-catalog.routes.js";
import { productPricingRoutes } from "./modules/catalog/product-pricing.routes.js";
import { productPartnerPricingRoutes } from "./modules/catalog/product-partner-pricing.routes.js";
import { productEffectivePricingRoutes } from "./modules/catalog/product-effective-pricing.routes.js";
import { productContentRoutes } from "./modules/catalog/product-content.routes.js";
import { productMediaRoutes } from "./modules/catalog/product-media.routes.js";
import { openProductImage, ProductImageError } from "./modules/catalog/product-image-storage.js";
import { partnerCatalogRoutes } from "./modules/catalog/partner-catalog.routes.js";
import { productPriceComponentRoutes } from "./modules/catalog/product-price-components.routes.js";
import { productAgeBandRoutes } from "./modules/catalog/product-age-bands.routes.js";
import { productOptionRoutes } from "./modules/catalog/product-options.routes.js";
import { productExtraServiceRoutes } from "./modules/catalog/product-extra-services.routes.js";
import { promotionRoutes } from "./modules/catalog/promotions.routes.js";
import { productAvailabilityRoutes } from "./modules/catalog/product-availability.routes.js";
import { publicCatalogRoutes } from "./modules/catalog/public-catalog.routes.js";
import { platformStopSellRoutes } from "./modules/catalog/platform-stop-sell.routes.js";
import { productDepartureOperationsRoutes } from "./modules/catalog/product-departure-operations.routes.js";
import { commercialFxRoutes } from "./modules/finance/commercial-fx.routes.js";
import { liveFxRoutes } from "./modules/finance/live-fx.routes.js";
import { partnerStatementRoutes, platformStatementRoutes } from "./modules/finance/partner-statement.routes.js";
import { partnerBusinessMessageRoutes, platformBusinessMessageRoutes } from "./modules/finance/business-message.routes.js";
import { partnerDisputeRoutes, platformDisputeRoutes } from "./modules/finance/dispute.routes.js";
import { notificationRoutes } from "./modules/notifications/notification.routes.js";
import { platformChatRoutes, partnerChatRoutes } from "./modules/chat/chat.routes.js";
import { mailDeliveryRoutes } from "./modules/notifications/mail-delivery.routes.js";
import { securityPolicyRoutes } from "./modules/notifications/security-policy.routes.js";
import { operationsRoutes } from "./modules/notifications/operations.routes.js";
import { partnerBookingDraftRoutes, platformBookingDraftRoutes } from "./modules/bookings/booking-draft.routes.js";
import { platformBookingTagRoutes, partnerBookingTagRoutes } from "./modules/bookings/booking-tag.routes.js";
import { partnerGroupRoutes } from "./modules/partners/partner-group.routes.js";
import { productPartnerAccessRoutes } from "./modules/catalog/product-partner-access.routes.js";
import { guideRoutes } from "./modules/catalog/guide.routes.js";
import { productPartnerSimulationRoutes } from "./modules/catalog/product-partner-simulation.routes.js";
import { productDocumentRequirementRoutes } from "./modules/catalog/product-document-requirements.routes.js";
import { productPassengerFieldRoutes } from "./modules/catalog/product-passenger-fields.routes.js";
import { partnerReportRoutes, platformReportRoutes } from "./modules/reports/report.routes.js";
import { partnerSearchRoutes, platformSearchRoutes } from "./modules/search/search.routes.js";
import { auditCenterRoutes } from "./modules/audit/audit-center.routes.js";
import { platformOverviewRoutes, partnerOverviewRoutes } from "./modules/overview/overview.routes.js";
import { navigationSummaryRoutes } from "./modules/overview/navigation-summary.routes.js";
import { publicLocalizationRoutes, preferenceLocalizationRoutes, platformLocalizationRoutes } from "./modules/localization/localization.routes.js";
import { productExceptionRuleRoutes } from "./modules/bookings/product-exception-rule.routes.js";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./auth.js";
import { env } from "./env.js";
import express, { type ErrorRequestHandler, type Express, type Response, type RequestHandler } from "express";

function requestIdFrom(response: Response): string {
  return response.locals["requestId"] as string;
}

function parserErrorType(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("type" in error)) {
    return null;
  }

  return typeof error.type === "string" ? error.type : null;
}

export const apiErrorHandler: ErrorRequestHandler = (
  error: unknown,
  request,
  response,
  next,
) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const requestId = requestIdFrom(response);
  if (error instanceof AccessError) { response.status(error.status).json({ error: error.code, message: error.message, requestId }); return; }
  const errorType = parserErrorType(error);
  if (error instanceof StorageCapacityError) {
    response.status(507).json({ error: "STORAGE_CAPACITY", message: error.message, requestId: requestIdFrom(response) }); return;
  }
  if (error instanceof DocumentStorageNotFoundError || error instanceof DocumentStorageUnavailableError) {
    response.status(error instanceof DocumentStorageNotFoundError ? 404 : 503).json({
      error: error instanceof DocumentStorageNotFoundError ? "FILE_NOT_FOUND" : "STORAGE_UNAVAILABLE", message: error.message, requestId });
    return;
  }
  if (error instanceof AvailabilityConflictError) {
    response.status(409).json({ error: "TIME_SLOT_UNAVAILABLE", message: error.message, requestId }); return;
  }
  if (error instanceof WalletError) {
    response.status(error.status).json({ error: error.code, message: error.message, requestId });
    return;
  }

  if (error instanceof ConcurrentMutationError) {
    response.status(409).json({ error: "STATE_CONFLICT", message: error.message, requestId });
    return;
  }

  if (error instanceof LedgerConflictError || error instanceof ProductImageError) {
    response.status(error instanceof LedgerConflictError ? 409 : 400).json({ error: "VALIDATION_CONFLICT", message: error.message, requestId });
    return;
  }

  const periodConflict = financialPeriodConflict(error);
  if (periodConflict) {
    response.status(409).json({ error: "FINANCIAL_PERIOD_CONFLICT", message: periodConflict, requestId });
    return;
  }

  if (error instanceof PartnerProfileValidationError) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: error.message, requestId });
    return;
  }

  if (errorType === "entity.parse.failed") {
    response.status(400).json({
      error: "INVALID_JSON",
      message: "The request body must contain valid JSON.",
      requestId,
    });
    return;
  }

  const bodyError = error as { code?: string; status?: number; expose?: boolean } | null;
  if (errorType === "encoding.unsupported" || errorType === "charset.unsupported") {
    response.status(415).json({ error: "UNSUPPORTED_ENCODING", message: "This request uses an unsupported encoding. Send UTF-8 JSON or upload the original file.", requestId });
    return;
  }
  if (errorType === "request.aborted" || errorType === "request.size.invalid" ||
      request.headers["content-encoding"] && (["Z_DATA_ERROR", "Z_BUF_ERROR", "Z_STREAM_ERROR"].includes(bodyError?.code ?? "") || bodyError?.status === 400 && bodyError.expose)) {
    response.status(400).json({ error: "INVALID_REQUEST_BODY", message: "The request body could not be read. Send valid data and try again.", requestId });
    return;
  }

  if (errorType === "entity.too.large") {
    response.status(413).json({
      error: "PAYLOAD_TOO_LARGE",
      message: "The request body is too large.",
      requestId,
    });
    return;
  }

  if (databaseConcurrencyConflict(error)) {
    const read = ["GET", "HEAD"].includes(request.method) || request.method === "POST" && /^\/api\/(platform|partner)\/search\/?$/.test(request.path);
    response.setHeader("retry-after", "1");
    response.status(read ? 503 : 409).json({ error: read ? "SERVICE_BUSY" : "STATE_CONFLICT",
      message: read ? "The latest details are temporarily unavailable. Please try again shortly."
        : "Another update happened at the same time. Reload the latest details before trying again.", requestId });
    console.warn(JSON.stringify({ event: "api_concurrency_conflict", requestId, ...operationalError(error) }));
    return;
  }
  if (temporaryDatabaseFailure(error)) {
    response.setHeader("retry-after", "1");
    response.status(503).json({ error: "SERVICE_BUSY", message: "The service is temporarily busy. Please try again shortly.", requestId });
    console.warn(JSON.stringify({ event: "api_capacity_unavailable", requestId, ...operationalError(error) }));
    return;
  }
  console.error(JSON.stringify({
    level: "error",
    event: "unhandled_api_error",
    requestId,
    method: request.method,
    path: request.path,
    ...operationalError(error),
  }));

  response.status(500).json({
    error: "INTERNAL_ERROR",
    message: "An unexpected error occurred.",
    requestId,
  });
};

export function createApp(options: { rateLimiter?: RequestHandler } = {}): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use((_request, response, next) => {
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("referrer-policy", "strict-origin-when-cross-origin");
    response.setHeader("x-frame-options", "DENY");
    if (process.env["NODE_ENV"] === "production") {
      response.setHeader("strict-transport-security", `max-age=31536000${env.HSTS_INCLUDE_SUBDOMAINS === "true" ? "; includeSubDomains" : ""}`);
    }
    next();
  });
  if (env.TRUSTED_PROXY_IPS.length) app.set("trust proxy", env.TRUSTED_PROXY_IPS);
  app.use((request, response, next) => {
    const startedAt = process.hrtime.bigint();
    const metrics = { dbOperations: 0, dbOperationMs: 0, dbSlowOperations: 0 };
    // Express resolves the direct peer or an explicitly trusted proxy before
    // Better Auth sees the forwarded request. Never pass through a client-set IP.
    request.headers["x-forwarded-for"] = request.ip ?? request.socket.remoteAddress ?? "";
    const requestId = randomUUID();
    response.locals["requestId"] = requestId;
    response.setHeader("x-request-id", requestId);
    const sendJson = response.json.bind(response);
    response.json = (body: unknown) => sendJson(response.statusCode >= 400 && typeof body === "object" && body !== null ? { ...body, requestId } : body);
    response.once("finish", () => {
      const route = request.route?.path;
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      // A live connection's lifetime is not an HTTP response latency sample.
      const streaming = String(response.getHeader("content-type") ?? "").startsWith("text/event-stream");
      if (!streaming) processMetrics.observe(response.statusCode, durationMs, metrics.dbOperations);
      console.info(JSON.stringify({ event: "http_request", requestId,
        method: request.method, route: typeof route === "string" ?
          route.startsWith("/api/") ? route : `${request.baseUrl}${route}` :
          Array.isArray(route) ? `${request.baseUrl}[${route.join("|")}]` : "unmatched",
        statusCode: response.statusCode, durationMs: Math.round(durationMs * 100) / 100, ...(streaming ? { streaming: true } : {}),
        dbOperations: metrics.dbOperations, dbOperationMs: Math.round(metrics.dbOperationMs * 100) / 100,
        dbSlowOperations: metrics.dbSlowOperations }));
    });
    requestMetrics.run(metrics, next);
  });

  app.get("/public/product-images/:filename", async (request, response, next) => {
    try {
      const image = await openProductImage(request.params["filename"] as string);
      if (!image) { response.status(404).end(); return; }
      response.set({ "content-type": "image/webp", "content-length": String(image.size),
        "x-content-type-options": "nosniff", "cache-control": "public, max-age=31536000, immutable" });
      if (request.method === "HEAD") { image.stream.destroy(); response.end(); return; }
      await pipeline(image.stream, response);
    } catch (error) { next(error); }
  });

  // Better Auth must receive the raw request before Express body parsers consume it.
  app.use("/api", options.rateLimiter ?? requestRateLimit("api_global_ip", env.API_RATE_LIMIT_PER_MINUTE));
  app.all("/api/auth/*splat", toNodeHandler(auth));
  app.use("/api", enforceMutationOrigin);
  // A complete translated catalog can exceed the normal JSON request limit.
  app.post(["/api/platform/languages/:code/import", "/api/platform/languages/:code/package"], express.json({ limit: "10mb" }));
  app.use(express.json({ limit: "1mb" }));
  app.use(accessGateway);
  app.use("/api/access-context", accessContextRoutes);
  app.use("/api/staff-password", staffPasswordRoutes);
  app.use("/api/staff-invitations", publicStaffInvitationRoutes);
  app.use("/api/platform/bookings", bookingAssignmentRoutes("PLATFORM"));
  app.use("/api/partner/bookings", bookingAssignmentRoutes("PARTNER"));
  app.use("/api/platform", managementRoutes("PLATFORM"));
  app.use("/api/partner", managementRoutes("PARTNER"));

  app.use("/api/platform/partners", partnerRoutes);
  app.use("/api/platform/partners/:partnerId/invitations", partnerInvitationRoutes);
  app.use("/api/platform/partners/:partnerId/operators", partnerOperatorRoutes);

  app.use("/api/partner-invitations", partnerInvitationPublicRoutes);
  app.use("/api/partner-registration", partnerRegistrationRoutes);
  app.use("/api/auth-recovery", authRecoveryRoutes);
  app.use("/api/partner/me", partnerCompanyContextRoutes);
  app.use("/api/partner/access", partnerCompanyAccessRoutes);
  app.use("/api/partner/catalog", partnerCatalogRoutes);
  app.use("/api/platform/overview", platformOverviewRoutes);
  app.use("/api/partner/overview", partnerOverviewRoutes);
  app.use("/api/platform/navigation-summary", navigationSummaryRoutes("platform"));
  app.use("/api/partner/navigation-summary", navigationSummaryRoutes("partner"));
  app.use("/api/platform/catalog", productCatalogRoutes);
  app.use("/api/platform/catalog", productContentRoutes);
  app.use("/api/platform/catalog", productMediaRoutes);
  app.use("/api/platform/catalog", productPriceComponentRoutes);
  app.use("/api/platform/catalog", productAgeBandRoutes);
  app.use("/api/platform/catalog", productOptionRoutes);
  app.use("/api/platform/catalog", productExtraServiceRoutes);
  app.use("/api/platform/catalog", promotionRoutes);
  app.use("/api/platform/catalog", productAvailabilityRoutes);
  app.use("/api/platform/catalog", platformStopSellRoutes);
  app.use("/api/platform/catalog", productDepartureOperationsRoutes);
  app.use("/api/platform/catalog", productPartnerAccessRoutes);
  app.use("/api/platform/catalog", guideRoutes);
  app.use("/api/platform/catalog", productPartnerSimulationRoutes);
  app.use("/api/platform/partner-groups", partnerGroupRoutes);
  app.use("/api/platform/catalog", productDocumentRequirementRoutes);
  app.use("/api/platform/catalog", productPassengerFieldRoutes);
  app.use("/api/platform/catalog", productExceptionRuleRoutes);
  app.use("/api/platform/finance", commercialFxRoutes);
  app.use("/api/platform/finance", liveFxRoutes);
  app.use("/api/platform/statements", platformStatementRoutes);
  app.use("/api/partner/statements", partnerStatementRoutes);
  app.use("/api/platform/messages", platformBusinessMessageRoutes);
  app.use("/api/partner/messages", partnerBusinessMessageRoutes);
  app.use("/api/platform/disputes", platformDisputeRoutes);
  app.use("/api/partner/disputes", partnerDisputeRoutes);
  app.use("/api/notifications", notificationRoutes);
  app.use("/api/platform/chat", platformChatRoutes);
  app.use("/api/partner/chat", partnerChatRoutes);
  app.use("/api/platform/mail-delivery", mailDeliveryRoutes);
  app.use("/api/security-policy", securityPolicyRoutes);
  app.use("/api/platform/operations", operationsRoutes);
  app.use("/api/partner/bookings", partnerBookingDraftRoutes);
  app.use("/api/partner/wallet", partnerWalletRoutes);
  app.use("/api/platform/wallet", platformWalletRoutes);
  app.use("/api/platform/bookings", platformBookingDraftRoutes);
  app.use("/api/platform/reports", platformReportRoutes);
  app.use("/api/partner/reports", partnerReportRoutes);
  app.use("/api/platform/search", platformSearchRoutes);
  app.use("/api/platform/audit", auditCenterRoutes);
  app.use("/api/localization", publicLocalizationRoutes);
  app.use("/api/public/catalog", publicCatalogRoutes);
  app.use("/api/localization/preference", preferenceLocalizationRoutes);
  app.use("/api/platform/languages", platformLocalizationRoutes);
  app.use("/api/partner/search", partnerSearchRoutes);
  app.use("/api/platform/booking-tags", platformBookingTagRoutes);
  app.use("/api/partner/booking-tags", partnerBookingTagRoutes);
  app.use("/api/platform/catalog/products/:productId/base-prices", productPricingRoutes);
  app.use("/api/platform/catalog/products/:productId/partner-price-overrides", productPartnerPricingRoutes);
  app.use("/api/platform/catalog/products/:productId/effective-prices", productEffectivePricingRoutes);
  app.get("/api/auth-capabilities", (_request, response) => {
    response.setHeader("cache-control", "no-store");
    response.json({ data: { providers: [
      ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? ["google"] : []),
    ] } });
  });
  // MON-03: Distinct process liveness vs operational database readiness
  const handleLiveness = (_request: import("express").Request, response: import("express").Response) => {
    response.status(200).json({
      service: "fourth-piramida-api",
      status: "ok",
    });
  };
  app.get("/health", handleLiveness);
  app.get("/health/live", handleLiveness);

  let readiness: { checkedAt: number; ok: boolean } | null = null;
  let readinessCheck: Promise<boolean> | null = null;
  const handleReadiness = async (_request: import("express").Request, response: import("express").Response) => {
    if (serviceState.draining) { response.status(503).json({ status: "draining" }); return; }
    if (!readiness || Date.now() - readiness.checkedAt > 2000) {
      readinessCheck ??= (async () => {
        try {
          await database.$transaction(async (tx) => { await tx.$queryRaw`SELECT 1`; }, { maxWait: 1500, timeout: 1000 });
          return true;
        } catch { return false; }
      })().then((ok) => { readiness = { checkedAt: Date.now(), ok }; return ok; })
        .finally(() => { readinessCheck = null; });
      await readinessCheck;
    }
    response.status(readiness?.ok ? 200 : 503).json({ status: readiness?.ok ? "ready" : "unavailable" });
  };
  app.get("/ready", handleReadiness);
  app.get("/health/ready", handleReadiness);

  app.use("/api", (_request, response) => {
    response.status(404).json({
      error: "NOT_FOUND",
      message: "The requested API resource was not found.",
      requestId: requestIdFrom(response),
    });
  });

  app.use(apiErrorHandler);

  return app;
}
