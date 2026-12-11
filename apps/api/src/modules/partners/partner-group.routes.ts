import { Router } from "express";
import { z } from "zod";
import { requireRole, type RequestSession } from "../../authorization.js";
import { database, databaseSchemaSql } from "../../database.js";
import { cursorQuerySchema, cursorResult } from "../../cursor-pagination.js";
import { partnerGroupToolsRoutes, groupMemberQuery, groupMemberWhere } from "./partner-group-tools.routes.js";
import { businessLabels, requestedBusinessLocale } from "../localization/business-labels.js";

export const partnerGroupRoutes = Router();
partnerGroupRoutes.use(requireRole("PLATFORM_ADMIN"));
partnerGroupRoutes.use(partnerGroupToolsRoutes);
const fields = z.object({ name: z.string().trim().min(2).max(200), description: z.string().trim().max(1000).nullable(),
  isArchived: z.boolean(), reason: z.string().trim().max(1000).optional() }).strict();
const actor = (response: { locals: Record<string, unknown> }) => (response.locals["authSession"] as NonNullable<RequestSession>).user.id;
partnerGroupRoutes.get("/", async (request, response, next) => {
  try {
    const query = cursorQuerySchema.extend({ selectedId: z.uuid().optional(), includeArchived: z.enum(["0", "1"]).default("0"), status: z.enum(["ACTIVE", "ARCHIVED", "ALL"]).optional() }).safeParse(request.query);
    if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
    const where = {
      ...(query.data.status === "ARCHIVED" ? { isArchived: true } : query.data.status === "ACTIVE" || query.data.includeArchived !== "1" && query.data.status !== "ALL" ? { isArchived: false } : {}),
      ...(query.data.search ? { OR: [{ name: { contains: query.data.search, mode: "insensitive" as const } }, { description: { contains: query.data.search, mode: "insensitive" as const } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      database.partnerGroup.findMany({ where, include: { _count: { select: { memberships: true } } },
        orderBy: [{ name: "asc" }, { id: "asc" }], ...(query.data.paged ? { take: query.data.limit + 1, ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}) } : {}) }),
      query.data.paged ? database.partnerGroup.count({ where }) : Promise.resolve(0),
    ]);
    const selected = query.data.selectedId ? await database.partnerGroup.findFirst({ where: { id: query.data.selectedId, isArchived: false }, include: { _count: { select: { memberships: true } } } }) : null;
    const countRows = selected && !rows.some(row => row.id === selected.id) ? [...rows, selected] : rows;
    const counts = countRows.length ? await database.$queryRawUnsafe<{ group_id: string; count: number }[]>(
      `SELECT group_id, COUNT(DISTINCT product_id)::integer AS count FROM ${databaseSchemaSql}.product_access_rules WHERE group_id = ANY($1::uuid[]) GROUP BY group_id`, countRows.map((row) => row.id)) : [];
    const productCounts = new Map(counts.map((row) => [row.group_id, row.count]));
    const locale = requestedBusinessLocale(request.query["locale"], request.headers.cookie);
    const translate = locale ? await businessLabels(locale, {
      "partner-group-name": countRows.map(row => row.name), "partner-group-description": countRows.map(row => row.description),
    }) : undefined;
    const view = ({ _count, ...row }: (typeof rows)[number]) => ({ ...row, partnerCount: _count.memberships,
      productCount: productCounts.get(row.id) ?? 0, localizedName: translate?.("partner-group-name", row.name),
      localizedDescription: row.description ? translate?.("partner-group-description", row.description) : null });
    const mapped = rows.map(view);
    response.json({ data: query.data.paged ? { ...cursorResult(mapped, query.data.limit, total), selected: selected ? view(selected) : null } : mapped });
  } catch (error) { next(error); }
});
partnerGroupRoutes.post("/", async (request, response, next) => {
  const parsed = fields.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: "VALIDATION_ERROR", message: "Enter a group name." }); return; }
  try {
    const result = await database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(917311, 1)::text AS lock`;
      const { reason, ...data } = parsed.data;
      const group = await tx.partnerGroup.create({ data });
      await tx.administrativeAuditEvent.create({ data: { actorId: actor(response), category: "PARTNER",
        entityType: "PARTNER_GROUP", entityId: group.id, action: "GROUP_CREATED", detail: JSON.stringify({ reason: reason || "Group created", after: data }) } });
      return group;
    }); response.status(201).json({ data: result });
  } catch (error) { next(error); }
});
partnerGroupRoutes.patch("/:groupId", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["groupId"]), parsed = fields.safeParse(request.body);
  if (!id.success || !parsed.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const result = await database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(917311, 1)::text AS lock`;
      const { reason, ...data } = parsed.data;
      const exists = await tx.partnerGroup.findUnique({ where: { id: id.data } });
      if (!exists) return null;
      const rules = await tx.productAccessRule.findMany({ where: { groupId: id.data }, select: { productId: true } });
      for (const productId of [...new Set(rules.map((rule) => rule.productId))].sort()) {
        await tx.product.update({ where: { id: productId }, data: { updatedAt: new Date() } });
      }
      const group = await tx.partnerGroup.update({ where: { id: id.data }, data });
      await tx.administrativeAuditEvent.create({ data: { actorId: actor(response), category: "PARTNER",
        entityType: "PARTNER_GROUP", entityId: group.id, action: "GROUP_UPDATED", detail: JSON.stringify({ reason: reason || "Group updated", before: exists, after: group }) } });
      return group;
    }); if (!result) { response.status(404).json({ error: "GROUP_NOT_FOUND" }); return; }
    response.json({ data: result });
  } catch (error) { next(error); }
});
partnerGroupRoutes.get("/:groupId/members", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["groupId"]);
  const query = groupMemberQuery.safeParse(request.query);
  if (!id.success || !query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const group = await database.partnerGroup.findUnique({ where: { id: id.data }, select: { id: true } });
    if (!group) { response.status(404).json({ error: "GROUP_NOT_FOUND" }); return; }
    const where = groupMemberWhere(id.data, query.data);
    const [members, total] = await Promise.all([
      database.partnerCompany.findMany({ where, select: { id: true, legalName: true, displayName: true, status: true },
        orderBy: [{ legalName: "asc" }, { id: "asc" }], ...(query.data.paged ? { take: query.data.limit + 1, ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}) } : {}) }),
      query.data.paged ? database.partnerCompany.count({ where }) : Promise.resolve(0),
    ]);
    const selected = query.data.selectedId ? await database.partnerCompany.findFirst({ where: { ...groupMemberWhere(id.data, { ...query.data, search: "" }), id: query.data.selectedId }, select: { id: true, legalName: true, displayName: true, status: true } }) : null;
    response.json({ data: query.data.paged ? { ...cursorResult(members, query.data.limit, total), selected } : members });
  } catch (error) { next(error); }
});
partnerGroupRoutes.post("/:groupId/members", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["groupId"]);
  const body = z.object({ action: z.enum(["ADD", "REMOVE"]), partnerIds: z.array(z.uuid()).min(1).max(1000),
    reason: z.string().trim().max(1000).optional() }).strict().safeParse(request.body);
  if (!id.success || !body.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  try {
    const result = await database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(917311, 1)::text AS lock`;
      const group = await tx.partnerGroup.findUnique({ where: { id: id.data } });
      if (!group) return { error: "GROUP_NOT_FOUND", code: 404 };
      if (group.isArchived) return { error: "GROUP_ARCHIVED", code: 409 };
      const ids = [...new Set(body.data.partnerIds)];
      if (await tx.partnerCompany.count({ where: { id: { in: ids } } }) !== ids.length) return { error: "PARTNER_NOT_FOUND", code: 404 };
      const rules = await tx.productAccessRule.findMany({ where: { groupId: id.data }, select: { productId: true } });
      // Serialize eligibility changes with bookings acquiring the affected product's capacity.
      for (const productId of [...new Set(rules.map((rule) => rule.productId))].sort()) {
        await tx.product.update({ where: { id: productId }, data: { updatedAt: new Date() } });
      }
      if (!(await tx.partnerGroup.updateMany({ where: { id: id.data, isArchived: false }, data: { updatedAt: new Date() } })).count) {
        return { error: "GROUP_ARCHIVED", code: 409 };
      }
      const changed = body.data.action === "ADD" ? await tx.partnerGroupMembership.createMany({
        data: ids.map((partnerCompanyId) => ({ groupId: id.data, partnerCompanyId })), skipDuplicates: true,
      }) : await tx.partnerGroupMembership.deleteMany({ where: { groupId: id.data, partnerCompanyId: { in: ids } } });
      await tx.administrativeAuditEvent.create({ data: { actorId: actor(response), category: "PARTNER", entityType: "PARTNER_GROUP",
        entityId: id.data, action: `GROUP_MEMBERS_${body.data.action}`, detail: JSON.stringify({ reason: body.data.reason || (body.data.action === "ADD" ? "Partners added to group" : "Partners removed from group"),
          changed: changed.count, partnerIds: ids }) } });
      return { changed: changed.count };
    }); if ("error" in result) { response.status(result.code ?? 409).json({ error: result.error }); return; }
    response.json({ data: result });
  } catch (error) { next(error); }
});
