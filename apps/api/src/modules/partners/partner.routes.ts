import crypto from "node:crypto";
import { env } from "../../env.js";
import { sendLocalizedTransactionalEmail } from "../localization/localized-email.js";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { database } from "../../database.js";
import { cursorQuerySchema, cursorResult } from "../../cursor-pagination.js";
import { mutationContext } from "../../mutation-context.js";

import { requireRole, type RequestSession } from "../../authorization.js";
import { hasPermission, type AccessContext } from "@fourth-piramida/access";

import { PrismaPartnerCompanyRepository } from "./prisma-partner.repository.js";
import { partnerCompanyStatuses } from "./partner.repository.js";
import {
  createPartnerCompanySchema,
  partnerIdSchema,
  updatePartnerCompanyProfileSchema,
  updatePartnerCompanyStatusSchema,
} from "./partner.schemas.js";
import {
  PartnerCompanyArchivedError,
  PartnerCompanyNotFoundError,
  PartnerCompanyService,
  PartnerCompanyTransitionError,
  PartnerExportLimitError,
} from "./partner.service.js";
import {
  PartnerCurrencyRequestService,
  PartnerCurrencyRequestValidationError,
} from "./partner-currency-request.service.js";

const repository = new PrismaPartnerCompanyRepository();
const service = new PartnerCompanyService(repository);
const currencyRequestService = new PartnerCurrencyRequestService();

export const partnerRoutes = Router();

partnerRoutes.use(requireRole("PLATFORM_ADMIN"));

function parsePartnerId(value: string | undefined) {
  return partnerIdSchema.safeParse(value);
}

function sendDomainError(
  error: unknown,
  response: Response,
): boolean {
  if (error instanceof PartnerCompanyNotFoundError) {
    response.status(404).json({
      error: "PARTNER_NOT_FOUND",
      message: error.message,
    });
    return true;
  }

  if (
    error instanceof PartnerCompanyTransitionError ||
    error instanceof PartnerCompanyArchivedError
  ) {
    response.status(409).json({
      error: "PARTNER_STATE_CONFLICT",
      message: error.message,
    });
    return true;
  }

  return false;
}

partnerRoutes.get("/currency-requests/pending", async (_request, response, next) => {
  try {
    const list = await currencyRequestService.listPendingRequestsGlobal();
    response.status(200).json({ data: list });
  } catch (error) {
    next(error);
  }
});

partnerRoutes.get("/lookup", async (request, response, next) => {
  try {
    const query = cursorQuerySchema.extend({ selectedId: z.uuid().optional(), status: z.enum(["ALL", "ACTIVE", "PENDING_REVIEW", "SUSPENDED"]).optional(), debtors: z.enum(["1"]).optional() }).safeParse(request.query);
    if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
    const balances = query.data.debtors ? await database.ledgerDailyTotal.groupBy({ by: ["partnerCompanyId", "currencyCode"], _sum: { signedAmount: true } }) : [];
    const debtors = [...new Set(balances.filter(b => b._sum.signedAmount?.greaterThan(0)).map(b => b.partnerCompanyId))];
    const trimmedSearch = query.data.search?.trim();
    const isUuid = Boolean(trimmedSearch && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmedSearch));
    const where = {
      archivedAt: null,
      ...(query.data.status && query.data.status !== "ALL" ? { status: query.data.status } : {}),
      ...(query.data.debtors ? { id: { in: debtors } } : {}),
      ...(trimmedSearch
        ? {
            OR: [
              { legalName: { contains: trimmedSearch, mode: "insensitive" as const } },
              { displayName: { contains: trimmedSearch, mode: "insensitive" as const } },
              ...(isUuid ? [{ id: trimmedSearch }] : []),
            ],
          }
        : {}),
    };
    const select = { id: true, legalName: true, displayName: true, status: true } as const;
    const partners = await database.partnerCompany.findMany({
      where, select, orderBy: [{ legalName: "asc" }, { id: "asc" }],
      ...(query.data.paged ? { take: query.data.limit + 1, ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}) } : {}),
    });
    const [total, selected] = await Promise.all([query.data.paged ? database.partnerCompany.count({ where }) : Promise.resolve(0), query.data.selectedId ? database.partnerCompany.findUnique({ where: { id: query.data.selectedId }, select }) : null]);
    response.status(200).json({ data: query.data.paged ? { ...cursorResult(partners, query.data.limit, total), selected } : partners });
  } catch (error) { next(error); }
});

function validateStrictSelectedPartnerIds(body: unknown): { error?: string; ids?: string[] } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { error: "Provide 1 to 500 valid agency UUIDs to export selected partners." };
  }
  const rawIds = (body as Record<string, unknown>)["ids"];
  if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 500) {
    return { error: "Provide 1 to 500 valid agency UUIDs to export selected partners." };
  }
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const cleaned: string[] = [];
  for (const item of rawIds) {
    if (typeof item !== "string" || !uuidRegex.test(item.trim())) {
      return { error: "Provide 1 to 500 valid agency UUIDs to export selected partners." };
    }
    cleaned.push(item.trim());
  }
  return { ids: [...new Set(cleaned)] };
}

function parseSelectedPartnerIds(raw: unknown): { error?: string; ids?: string[] } {
  if (raw === undefined || raw === null) return {};
  let split: string[] = [];
  if (Array.isArray(raw)) {
    split = raw.map(id => typeof id === "string" ? id.trim() : "").filter(Boolean);
  } else if (typeof raw === "string") {
    split = raw.split(",").map(id => id.trim()).filter(Boolean);
  } else {
    return { error: "Provide 1 to 500 valid agency UUIDs to export selected partners." };
  }
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (split.length === 0 || split.length > 500 || split.some(id => !uuidRegex.test(id))) {
    return { error: "Provide 1 to 500 valid agency UUIDs to export selected partners." };
  }
  return { ids: [...new Set(split)] };
}

async function sendPartnerExport(response: Response, filters: Parameters<typeof service.exportCsv>[0]) {
  try {
    const { csv, count } = await service.exportCsv(filters);
    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader("X-Total-Count", String(count));
    response.setHeader("Content-Disposition", `attachment; filename="partners-export-${count}-${new Date().toISOString().slice(0, 10)}.csv"`);
    response.status(200).send(csv);
  } catch (error) {
    if (!(error instanceof PartnerExportLimitError)) throw error;
    response.status(422).json({ error: "PARTNER_EXPORT_LIMIT", message: error.message });
  }
}

async function sendFilteredPartnerExport(request: Request, response: Response) {
  const filters = z.object({ search: z.string().trim().max(100).optional(), status: z.enum(partnerCompanyStatuses).optional() }).safeParse(request.query);
  const selected = parseSelectedPartnerIds(request.query["ids"]);
  if (!filters.success || selected.error) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: selected.error ?? "Invalid partner export filters." });
    return;
  }
  await sendPartnerExport(response, { ...filters.data, ids: selected.ids });
}

partnerRoutes.post("/export", async (request, response, next) => {
  try {
    const parsedIds = validateStrictSelectedPartnerIds(request.body);
    if (parsedIds.error || !parsedIds.ids) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: parsedIds.error ?? "Provide 1 to 500 valid agency UUIDs to export selected partners." });
      return;
    }
    await sendPartnerExport(response, { ids: parsedIds.ids });
  } catch (error) {
    next(error);
  }
});

partnerRoutes.get("/export", (request, response, next) => sendFilteredPartnerExport(request, response).catch(next));

partnerRoutes.get("/", async (request, response, next) => {
  try {
    if (request.query["format"] === "csv" || request.query["export"] === "csv") {
      await sendFilteredPartnerExport(request, response);
      return;
    }
    if (request.query["paged"] === "1") {
      const parsed = z.object({ cursor: z.uuid().optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
        search: z.string().trim().max(100).optional(),
        status: z.enum(partnerCompanyStatuses).optional() }).safeParse(request.query);
      if (!parsed.success) {
        response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid partner page filters." });
        return;
      }
      response.status(200).json({ data: await service.page(parsed.data.cursor ?? null,
        parsed.data.limit, parsed.data) });
      return;
    }
    const partners = await service.list();

    response.status(200).json({
      data: partners,
    });
  } catch (error) {
    next(error);
  }
});

partnerRoutes.post("/", async (request, response, next) => {
  try {
    const parsed = createPartnerCompanySchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The partner company payload is invalid.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const partner = await service.createDraft({
      ...parsed.data,
      displayName: parsed.data.displayName ?? null,
    });

    response.status(201).json({
      data: partner,
    });
  } catch (error) {
    next(error);
  }
});

partnerRoutes.get("/:partnerId/currency-requests", async (request, response, next) => {
  const id = parsePartnerId(request.params["partnerId"]);
  if (!id.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The partner id is invalid." });
    return;
  }

  try {
    const list = await currencyRequestService.listRequests(id.data);
    response.status(200).json({ data: list });
  } catch (error) {
    next(error);
  }
});

partnerRoutes.post("/:partnerId/currency-requests/:requestId/decision", async (request, response, next) => {
  const id = parsePartnerId(request.params["partnerId"]);
  if (!id.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The partner id is invalid." });
    return;
  }

  const authSession = response.locals["authSession"] as RequestSession | undefined;
  if (!authSession) {
    response.status(401).json({ error: "UNAUTHENTICATED", message: "Authentication is required." });
    return;
  }

  const parsed = z.object({
    decision: z.enum(["APPROVE_INSTANT", "APPROVE_SCHEDULED", "REJECT"]),
    effectiveDate: z.string().optional().nullable(),
    adminNotes: z.string().trim().max(1000).optional().nullable(),
  }).strict().safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "The decision payload is invalid.",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  try {
    const requestId = String(request.params["requestId"]);
    const updated = await currencyRequestService.decideRequest(
      requestId,
      authSession.user.id,
      parsed.data,
    );
    response.status(200).json({ data: updated });
  } catch (error) {
    if (error instanceof PartnerCurrencyRequestValidationError) {
      response.status(400).json({ error: "CURRENCY_DECISION_ERROR", message: error.message });
      return;
    }
    next(error);
  }
});

partnerRoutes.post("/:partnerId/scheduled-currency/apply-now", async (request, response, next) => {
  const id = parsePartnerId(request.params["partnerId"]);
  if (!id.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The partner id is invalid." });
    return;
  }

  const authSession = response.locals["authSession"] as RequestSession | undefined;
  if (!authSession) {
    response.status(401).json({ error: "UNAUTHENTICATED", message: "Authentication is required." });
    return;
  }

  const parsed = z.object({
    adminNotes: z.string().trim().max(1000).optional().nullable(),
  }).strict().safeParse(request.body ?? {});

  if (!parsed.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "The payload is invalid.",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  try {
    const updated = await currencyRequestService.applyScheduledCurrencyNow(
      id.data,
      authSession.user.id,
      parsed.data,
    );
    response.status(200).json({ data: updated });
  } catch (error) {
    if (error instanceof PartnerCurrencyRequestValidationError) {
      response.status(400).json({ error: "CURRENCY_ERROR", message: error.message });
      return;
    }
    next(error);
  }
});

partnerRoutes.post("/:partnerId/scheduled-currency/cancel", async (request, response, next) => {
  const id = parsePartnerId(request.params["partnerId"]);
  if (!id.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The partner id is invalid." });
    return;
  }

  const authSession = response.locals["authSession"] as RequestSession | undefined;
  if (!authSession) {
    response.status(401).json({ error: "UNAUTHENTICATED", message: "Authentication is required." });
    return;
  }

  const parsed = z.object({
    adminNotes: z.string().trim().max(1000).optional().nullable(),
  }).strict().safeParse(request.body ?? {});

  if (!parsed.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "The payload is invalid.",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  try {
    const updated = await currencyRequestService.cancelScheduledCurrency(
      id.data,
      authSession.user.id,
      parsed.data,
    );
    response.status(200).json({ data: updated });
  } catch (error) {
    if (error instanceof PartnerCurrencyRequestValidationError) {
      response.status(400).json({ error: "CURRENCY_ERROR", message: error.message });
      return;
    }
    next(error);
  }
});

partnerRoutes.get("/:partnerId", async (request, response, next) => {
  const id = parsePartnerId(request.params["partnerId"]);

  if (!id.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "The partner id is invalid.",
    });
    return;
  }

  try {
    const partner = await service.getById(id.data);

    response.status(200).json({
      data: partner,
    });
  } catch (error) {
    if (sendDomainError(error, response)) {
      return;
    }

    next(error);
  }
});

partnerRoutes.patch("/:partnerId", async (request, response, next) => {
  const id = parsePartnerId(request.params["partnerId"]);
  const parsed = updatePartnerCompanyProfileSchema.safeParse(request.body);

  if (!id.success || !parsed.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "The partner company update is invalid.",
      issues: parsed.success
        ? []
        : parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
    });
    return;
  }

  try {
    const partner = await service.updateProfile(id.data, parsed.data, mutationContext(response));

    response.status(200).json({
      data: partner,
    });
  } catch (error) {
    if (sendDomainError(error, response)) {
      return;
    }

    next(error);
  }
});

partnerRoutes.post(
  "/:partnerId/status",
  async (request, response, next) => {
    const id = parsePartnerId(request.params["partnerId"]);
    const parsed = updatePartnerCompanyStatusSchema.safeParse(
      request.body,
    );

    if (!id.success || !parsed.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "The requested partner status is invalid.",
      });
      return;
    }

    const access = response.locals["accessContext"] as AccessContext | undefined;
    if (access && !access.owner && !hasPermission(access, "partners.approve")) {
      response.status(403).json({
        error: "PERMISSION_REQUIRED",
        message: "Required permission: partners.approve. Your workspace owner can update your role.",
      });
      return;
    }

    try {
      const partner = await service.changeStatus(
        id.data,
        parsed.data.status,
        mutationContext(response, parsed.data.reason),
        undefined,
      );

      response.status(200).json({
        data: partner,
      });
    } catch (error) {
      if (sendDomainError(error, response)) {
        return;
      }

      next(error);
    }
  },
);

partnerRoutes.post("/:partnerId/reset-password", async (request, response, next) => {
  const params = z.object({ partnerId: z.uuid() }).safeParse(request.params);
  if (!params.success) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid partner id." });
    return;
  }
  const body = z.object({ operatorId: z.uuid().optional() }).safeParse(request.body ?? {});
  const partnerCompanyId = params.data.partnerId;
  const context = mutationContext(response);
  try {
    let operator = null;
    if (body.success && body.data.operatorId) {
      operator = await database.user.findFirst({
        where: { id: body.data.operatorId, partnerCompanyId },
        select: { id: true, name: true, email: true, role: true },
      });
    } else {
      operator = await database.user.findFirst({
        where: { partnerCompanyId, role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] } },
        orderBy: [{ role: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true, email: true, role: true },
      });
    }

    if (!operator) {
      response.status(404).json({
        error: "NO_OPERATOR_FOUND",
        message: "No operator account was found for this partner company. Please invite an operator first.",
      });
      return;
    }

    const token = crypto.randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await database.$transaction(async (tx) => {
      await tx.verification.deleteMany({
        where: {
          value: operator.id,
          identifier: { startsWith: "reset-password:" },
        },
      });

      await tx.verification.create({
        data: {
          identifier: `reset-password:${token}`,
          value: operator.id,
          expiresAt,
        },
      });

      await tx.session.deleteMany({ where: { userId: operator.id } });

      // SE-01: Password reset link generation does NOT lift suspension, auto-verify email, or clear password requirements
      await tx.administrativeAuditEvent.create({
        data: {
          actorId: context.actorId,
          requestId: context.requestId,
          partnerCompanyId,
          category: "SECURITY",
          entityType: "PARTNER_OPERATOR",
          entityId: operator.id,
          action: "PARTNER_OPERATOR_PASSWORD_RESET_GENERATED",
          detail: `Admin generated password reset link for ${operator.email}. Active sessions revoked.`,
        },
      });
    });

    const resetUrl = `${env.WEB_ORIGIN}/reset-password?token=${token}`;

    try {
      await sendLocalizedTransactionalEmail(
        operator.email,
        operator.id,
        "Reset your Fourth Piramida password",
        "Your account administrator generated a link to reset your password. It expires in one hour.\n\n{url}\n\nIf you did not expect this, please contact your administrator.",
        { url: resetUrl },
        { ctaUrl: resetUrl, ctaLabel: "Reset Password", badge: "SECURITY", classification: "SECURITY" },
      );
    } catch {
      // Best-effort email delivery
    }

    response.json({
      data: {
        operatorId: operator.id,
        name: operator.name,
        email: operator.email,
        token,
        resetUrl,
        expiresAt: expiresAt.toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
});
