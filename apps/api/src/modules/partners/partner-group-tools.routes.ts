import { Router } from "express";
import { z } from "zod";
import { createHash } from "node:crypto";
import { database, databaseSchemaSql } from "../../database.js";
import { cursorQuerySchema, cursorResult } from "../../cursor-pagination.js";
import type { RequestSession } from "../../authorization.js";
import { partnerCanBookProduct, partnerAccessTargetWhere, partnerAccessDateWhere } from "../catalog/product-partner-access.js";
import { partnerCompanyStatuses } from "./partner.repository.js";

// Mounted behind the parent router's PLATFORM_ADMIN guard.
export const partnerGroupToolsRoutes = Router();
export const groupMemberQuery = cursorQuerySchema.extend({ available: z.enum(["0", "1"]).default("0"),
  status: z.enum(["ALL", ...partnerCompanyStatuses]).default("ALL"), selectedId: z.uuid().optional() });
export function groupMemberWhere(groupId: string, query: z.infer<typeof groupMemberQuery>) {
  return { groupMemberships: query.available === "1" ? { none: { groupId } } : { some: { groupId } },
    ...(query.status !== "ALL" ? { status: query.status } : {}),
    ...(query.search ? { OR: [{ legalName: { contains: query.search, mode: "insensitive" as const } }, { displayName: { contains: query.search, mode: "insensitive" as const } }] } : {}) };
}
const identity = { id: true, legalName: true, displayName: true, status: true } as const;
const actorId = (response: { locals: Record<string, unknown> }) => (response.locals["authSession"] as NonNullable<RequestSession>).user.id;
function csv(value: string) { return `"${(/^[\s]*[=+@\-]/.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value).replaceAll('"', '""')}"`; }

partnerGroupToolsRoutes.post("/:groupId/duplicate", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["groupId"]);
  const input = z.object({ operationId: z.uuid(), name: z.string().trim().min(2).max(200), description: z.string().trim().max(1000).nullable(),
    copyMembers: z.boolean(), reason: z.string().trim().max(1000).optional() }).strict().safeParse(request.body);
  if (!id.success || !input.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const fingerprint = createHash("sha256").update(JSON.stringify({ sourceId: id.data, ...input.data })).digest("hex");
    const result = await database.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(917311, 1)::text AS lock`;
      const previous = await tx.partnerGroup.findUnique({ where: { id: input.data.operationId }, include: { _count: { select: { memberships: true } } } });
      if (previous) {
        const event = await tx.administrativeAuditEvent.findFirst({ where: { entityType: "PARTNER_GROUP", entityId: previous.id, action: "GROUP_COPIED", actorId: actorId(response) }, select: { detail: true } });
        if (!event?.detail || JSON.parse(event.detail).fingerprint !== fingerprint) return { error: "COPY_CONFLICT", code: 409, message: "This copy request changed. Close the form and try again." };
        return { group: previous, copiedMembers: previous._count.memberships };
      }
      const source = await tx.partnerGroup.findUnique({ where: { id: id.data } });
      if (!source) return { error: "GROUP_NOT_FOUND", code: 404, message: "Group not found." };
      if (await tx.partnerGroup.findFirst({ where: { name: { equals: input.data.name, mode: "insensitive" } }, select: { id: true } }))
        return { error: "GROUP_NAME_EXISTS", code: 409, message: "A group with this name already exists. Choose another name." };
      const group = await tx.partnerGroup.create({ data: { id: input.data.operationId, name: input.data.name, description: input.data.description, isArchived: false } });
      const copiedMembers = input.data.copyMembers ? await tx.$executeRawUnsafe(`INSERT INTO ${databaseSchemaSql}.partner_group_memberships (group_id,partner_company_id) SELECT $1::uuid,partner_company_id FROM ${databaseSchemaSql}.partner_group_memberships WHERE group_id=$2::uuid`, group.id, source.id) : 0;
      await tx.administrativeAuditEvent.create({ data: { actorId: actorId(response), category: "PARTNER", entityType: "PARTNER_GROUP", entityId: group.id, action: "GROUP_COPIED",
        detail: JSON.stringify({ reason: input.data.reason || "Group copied", sourceGroupId: source.id, sourceGroupName: source.name, copiedMembers, fingerprint, accessRulesCopied: false }) } });
      return { group, copiedMembers };
    });
    if ("error" in result) { response.status(result.code ?? 409).json(result); return; }
    const { _count: _ignored, ...group } = result.group as typeof result.group & { _count?: unknown };
    response.status(201).json({ data: { ...group, partnerCount: result.copiedMembers, productCount: 0 } });
  } catch (error) { next(error); }
});

partnerGroupToolsRoutes.get("/:groupId/tours", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["groupId"]), query = cursorQuerySchema.safeParse(request.query);
  if (!id.success || !query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    if (!await database.partnerGroup.findUnique({ where: { id: id.data }, select: { id: true } })) { response.status(404).json({ error: "GROUP_NOT_FOUND" }); return; }
    const where = { accessRules: { some: { groupId: id.data } }, ...(query.data.search ? { OR: [{ name: { contains: query.data.search, mode: "insensitive" as const } }, { code: { contains: query.data.search, mode: "insensitive" as const } }] } : {}) };
    const [rows, total] = await Promise.all([database.product.findMany({ where, orderBy: [{ name: "asc" }, { id: "asc" }], take: query.data.limit + 1,
      ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}), select: { id: true, name: true, code: true, status: true, partnerAccessMode: true,
        accessRules: { where: { groupId: id.data }, orderBy: { id: "asc" }, take: 10, select: { id: true, effect: true, startDate: true, endDate: true, schedule: { select: { scheduleType: true, weekdays: true, dates: true, extraDates: true } } } },
        _count: { select: { accessRules: { where: { groupId: id.data } } } } } }), database.product.count({ where })]);
    response.json({ data: cursorResult(rows.map(({ accessRules, _count, ...product }) => ({ ...product, rules: accessRules, ruleCount: _count.accessRules })), query.data.limit, total) });
  } catch (error) { next(error); }
});

partnerGroupToolsRoutes.get("/:groupId/activity", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["groupId"]), query = cursorQuerySchema.safeParse(request.query);
  if (!id.success || !query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    if (!await database.partnerGroup.findUnique({ where: { id: id.data }, select: { id: true } })) { response.status(404).json({ error: "GROUP_NOT_FOUND" }); return; }
    const where = { entityType: "PARTNER_GROUP", entityId: id.data };
    const [events, total] = await Promise.all([database.administrativeAuditEvent.findMany({ where, take: query.data.limit + 1, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}), select: { id: true, actorId: true, action: true, createdAt: true, detail: true } }), database.administrativeAuditEvent.count({ where })]);
    const actors = await database.user.findMany({ where: { id: { in: events.flatMap(event => event.actorId ? [event.actorId] : []) } }, select: { id: true, name: true } });
    const names = new Map(actors.map(actor => [actor.id, actor.name]));
    const items = events.map(event => {
      let detail: Record<string, unknown> = {}; try { const parsed = event.detail ? JSON.parse(event.detail) : {}; if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) detail = parsed; } catch { /* Older audit text is retained in the audit center. */ }
      const before = detail["before"] as { isArchived?: boolean } | undefined, after = detail["after"] as { isArchived?: boolean } | undefined;
      const action = event.action === "GROUP_UPDATED" && before?.isArchived !== after?.isArchived ? after?.isArchived ? "GROUP_ARCHIVED" : "GROUP_RESTORED" : event.action;
      return { id: event.id, action, createdAt: event.createdAt, actorName: event.actorId ? names.get(event.actorId) ?? null : null,
        reason: typeof detail["reason"] === "string" ? detail["reason"] : null,
        count: typeof detail["changed"] === "number" ? detail["changed"] : typeof detail["copiedMembers"] === "number" ? detail["copiedMembers"] : typeof detail["exportedRows"] === "number" ? detail["exportedRows"] : null };
    });
    response.json({ data: cursorResult(items, query.data.limit, total) });
  } catch (error) { next(error); }
});

partnerGroupToolsRoutes.get("/:groupId/members/export", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["groupId"]), query = groupMemberQuery.safeParse(request.query);
  if (!id.success || !query.success || query.data.available === "1") { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const group = await database.partnerGroup.findUnique({ where: { id: id.data }, select: { name: true } });
    if (!group) { response.status(404).json({ error: "GROUP_NOT_FOUND" }); return; }
    response.setHeader("Content-Type", "text/csv; charset=utf-8"); response.setHeader("Content-Disposition", `attachment; filename="partner-group-${id.data}-members.csv"`); response.setHeader("Cache-Control", "private, no-store");
    async function write(chunk: string) {
      if (response.destroyed || response.write(chunk)) return;
      await new Promise<void>(resolve => { function done() { response.off("drain", done); response.off("close", done); resolve(); } response.once("drain", done); response.once("close", done); });
    }
    await write("\uFEFFGroup,Legal name,Display name,Status,Partner ID\r\n");
    let cursor: string | undefined; let count = 0;
    while (!response.destroyed) {
      const rows = await database.partnerCompany.findMany({ where: groupMemberWhere(id.data, query.data), select: identity, orderBy: { id: "asc" }, take: 500, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      if (!rows.length) break;
      await write(rows.map(row => [group.name, row.legalName, row.displayName ?? "", row.status, row.id].map(csv).join(",") + "\r\n").join("")); count += rows.length; cursor = rows.at(-1)!.id;
    }
    if (!response.destroyed) {
      await database.administrativeAuditEvent.create({ data: { actorId: actorId(response), category: "PARTNER", entityType: "PARTNER_GROUP", entityId: id.data, action: "GROUP_MEMBERS_EXPORTED", detail: JSON.stringify({ exportedRows: count, search: query.data.search ?? null, status: query.data.status }) } });
      response.end();
    }
  } catch (error) { if (response.headersSent) response.destroy(error instanceof Error ? error : undefined); else next(error); }
});

partnerGroupToolsRoutes.get("/:groupId/access-preview", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["groupId"]), query = z.object({ productId: z.uuid(), partnerCompanyId: z.uuid(), serviceDate: z.iso.date() }).safeParse(request.query);
  if (!id.success || !query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const result = await database.$transaction(async tx => {
    const membership = await tx.partnerGroupMembership.findUnique({ where: { groupId_partnerCompanyId: { groupId: id.data, partnerCompanyId: query.data.partnerCompanyId } }, select: { partnerCompany: { select: identity } } });
    if (!membership) return { error: "MEMBER_NOT_FOUND", message: "Select a current member of this group." };
    const product = await tx.product.findUnique({ where: { id: query.data.productId }, select: { id: true, name: true, status: true, partnerAccessMode: true, category: { select: { isActive: true } } } });
    if (!product) return { error: "PRODUCT_NOT_FOUND" };
    const date = new Date(`${query.data.serviceDate}T00:00:00Z`), partnerId = query.data.partnerCompanyId;
    const where = { productId: product.id, AND: [partnerAccessTargetWhere(partnerId), partnerAccessDateWhere(date)] };
    const [rules, denyCount, allowed] = await Promise.all([tx.productAccessRule.findMany({ where, take: 50, orderBy: [{ effect: "desc" }, { id: "asc" }],
      select: { id: true, effect: true, target: true, startDate: true, endDate: true, group: { select: { name: true } } } }), tx.productAccessRule.count({ where: { ...where, effect: "DENY" } }), partnerCanBookProduct(product.id, partnerId, date, tx)]);
    const partnerActive = membership.partnerCompany.status === "ACTIVE";
    const canCreateBooking = Boolean(allowed && partnerActive);
    const reason = product.status !== "PUBLISHED" ? "NOT_PUBLISHED" : !product.category.isActive ? "CATEGORY_INACTIVE" : denyCount ? "EXCLUSION" : !allowed ? "NO_ALLOW" : product.partnerAccessMode === "PUBLIC" ? "PUBLIC" : "ALLOW_RULE";
    return { data: { allowed, canCreateBooking, productRuleAllowed: allowed, partnerOperationalAllowed: partnerActive, reason, partner: membership.partnerCompany, product: { id: product.id, name: product.name }, serviceDate: query.data.serviceDate, rules } };
    }, { isolationLevel: "RepeatableRead" });
    if ("error" in result) { response.status(404).json(result); return; }
    response.json(result);
  } catch (error) { next(error); }
});
