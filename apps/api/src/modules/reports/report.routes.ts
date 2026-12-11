import { Router, type NextFunction, type Request, type Response } from "express";
import { requestRateLimit } from "../../request-rate-limit.js";
import * as z from "zod";
import { requireRole } from "../../authorization.js";
import { requirePartnerOperationalAccess } from "../partner-workspace/partner-company-access.middleware.js";
import { PartnerCompanyAccessService, type PartnerCompanyAccessView } from "../partner-workspace/partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "../partner-workspace/prisma-partner-company-context.repository.js";
import { hasPermission, type AccessContext } from "@fourth-piramida/access";
import { ReportConflictError, ReportService, reportCsv } from "./report.service.js";

const service = new ReportService();
const access = new PartnerCompanyAccessService(new PrismaPartnerCompanyContextRepository());
const query = z.object({ from: z.iso.date(), to: z.iso.date(),
  partnerCompanyId: z.uuid().optional(), format: z.enum(["csv"]).optional() });

function handler(isPartner: boolean) {
  return async (request: Request, response: Response, next: NextFunction) => {
    const parsed = query.safeParse(request.query);
    const scope = isPartner ? (response.locals["partnerAccess"] as PartnerCompanyAccessView | undefined)?.partnerCompanyId : null;
    if (!parsed.success || isPartner && (!scope || parsed.data.partnerCompanyId)) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "Choose a valid report date range." });
      return;
    }
    try {
      const accessCtx = response.locals["accessContext"] as AccessContext | undefined;
      const authSession = response.locals["authSession"] as { user?: { role?: string } } | undefined;
      const isOwner = Boolean(accessCtx?.owner || authSession?.user?.role === "PLATFORM_ADMIN" || (isPartner && authSession?.user?.role === "PARTNER_ADMIN"));
      const canOpsExport = isOwner || Boolean(accessCtx && hasPermission(accessCtx, "reports.export"));
      const canFinanceExport = isOwner || Boolean(accessCtx && hasPermission(accessCtx, "financial_reports.export"));

      if (parsed.data.format === "csv" && !canOpsExport && !canFinanceExport) {
        response.status(403).json({ error: "FORBIDDEN", message: "You do not have permission to export reports." });
        return;
      }

      const exportSections = parsed.data.format === "csv" ? {
        includeFinance: canFinanceExport,
        includeOperations: canOpsExport,
      } : undefined;

      const report = await service.summary({ from: parsed.data.from, to: parsed.data.to,
        partnerCompanyId: scope ?? parsed.data.partnerCompanyId ?? null }, exportSections);
      response.setHeader("cache-control", "private, no-store");
      if (parsed.data.format === "csv") {
        response.setHeader("content-type", "text/csv; charset=utf-8");
        response.setHeader("content-disposition", `attachment; filename="fourth-piramida-report-${parsed.data.from}-${parsed.data.to}.csv"`);
        response.status(200).send(reportCsv(report, { includeFinance: canFinanceExport, includeOperations: canOpsExport }));
      } else response.status(200).json({ data: report });
    } catch (error) {
      if (error instanceof ReportConflictError) response.status(400).json({ error: "REPORT_FILTER_ERROR", message: error.message });
      else next(error);
    }
  };
}

export const platformReportRoutes = Router();
platformReportRoutes.use(requireRole("PLATFORM_ADMIN"));
platformReportRoutes.get("/summary", requestRateLimit("reports", 30), handler(false));
export const partnerReportRoutes = Router();
partnerReportRoutes.use(requireRole("PARTNER_ADMIN"));
partnerReportRoutes.use(requirePartnerOperationalAccess(access));
partnerReportRoutes.get("/summary", requestRateLimit("reports", 30), handler(true));
