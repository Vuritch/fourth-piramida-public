import { Router, type Request } from "express";
import { z } from "zod";
import { database } from "../../database.js";
import { requireRole } from "../../authorization.js";
import { cursorQuerySchema, cursorResult } from "../../cursor-pagination.js";
import { businessLabels, requestedBusinessLocale } from "../localization/business-labels.js";

async function localizedTags<T extends { label: string }>(rows: T[], locale: string | undefined) {
  if (!locale) return rows;
  const t = await businessLabels(locale, { "booking-tag": rows.map(row => row.label) });
  return rows.map(row => ({ ...row, localizedLabel: t("booking-tag", row.label) }));
}
export const platformBookingTagRoutes=Router();
platformBookingTagRoutes.use(requireRole("PLATFORM_ADMIN"));
platformBookingTagRoutes.get("/",async (request,response,next)=>{
  const query = cursorQuerySchema.safeParse(request.query);
  if (!query.success) { response.status(400).json({ error: "VALIDATION_ERROR" }); return; }
  const where = query.data.search ? { label: { contains: query.data.search, mode: "insensitive" as const } } : {};
  try { const [rows, total] = await Promise.all([
    database.bookingTag.findMany({ where, orderBy: [{ label: "asc" }, { id: "asc" }], ...(query.data.paged ? { take: query.data.limit + 1, ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}) } : {}) }),
    query.data.paged ? database.bookingTag.count({ where }) : Promise.resolve(0),
  ]); const labels = await localizedTags(rows, requestedBusinessLocale(request.query["locale"], request.headers.cookie));
  response.json({ data: query.data.paged ? cursorResult(labels, query.data.limit, total) : labels }); } catch(error){next(error);}
});
for(const update of [false,true]) platformBookingTagRoutes[update?"put":"post"](update?"/:id":"/",async(request: Request,response,next)=>{
  const id=update?z.uuid().safeParse(request.params["id"]):null;
  const body=z.object({label:z.string().trim().min(1).max(80),isActive:z.boolean(),reason:z.string().trim().max(1000).optional()}).strict().safeParse(request.body);
  if(!body.success||id&&!id.success){response.status(400).json({message:"Enter a valid tag label."});return;}
  try{const row=await database.$transaction(async(tx)=>{const before=update?await tx.bookingTag.findUnique({where:{id:id!.data!}}):null;
    if(update&&!before){const error=new Error("The booking tag was not found.");Object.assign(error,{status:404});throw error;}
    const tag=update?await tx.bookingTag.update({where:{id:id!.data!},data:{label:body.data.label,isActive:body.data.isActive}}):await tx.bookingTag.create({data:{label:body.data.label,isActive:body.data.isActive}});
    await tx.administrativeAuditEvent.create({data:{actorId:response.locals["authSession"].user.id,category:"BOOKING",entityType:"BOOKING_TAG",entityId:tag.id,action:update?"BOOKING_TAG_UPDATED":"BOOKING_TAG_CREATED",detail:JSON.stringify({reason:body.data.reason || (update ? "Booking tag updated" : "Booking tag created"),before,after:tag})}});return tag;});response.status(update?200:201).json({data:row});
  }catch(error){if((error as {code?:string}).code==="P2002"){response.status(409).json({message:"A booking tag with this label already exists."});return;}next(error);}
});
platformBookingTagRoutes.delete("/:id", async (request: Request, response, next) => {
  const id = z.uuid().safeParse(request.params["id"]);
  if (!id.success) { response.status(400).json({ message: "Enter a valid tag ID." }); return; }
  try {
    const result = await database.$transaction(async (tx) => {
      const before = await tx.bookingTag.findUnique({ where: { id: id.data } });
      if (!before) {
        const error = new Error("The booking tag was not found.");
        Object.assign(error, { status: 404 });
        throw error;
      }
      const inUseCount = await tx.booking.count({
        where: { tagIds: { has: id.data } },
      });
      if (inUseCount > 0) {
        const updated = await tx.bookingTag.update({
          where: { id: id.data },
          data: { isActive: false },
        });
        await tx.administrativeAuditEvent.create({
          data: {
            actorId: response.locals["authSession"].user.id,
            category: "BOOKING",
            entityType: "BOOKING_TAG",
            entityId: id.data,
            action: "BOOKING_TAG_DEACTIVATED",
            detail: JSON.stringify({
              reason: "Booking tag in use by existing bookings; deactivated to preserve historical booking records",
              before,
              after: updated,
              inUseCount,
            }),
          },
        });
        return { id: updated.id, deactivated: true };
      }
      await tx.bookingTag.delete({ where: { id: id.data } });
      await tx.administrativeAuditEvent.create({
        data: {
          actorId: response.locals["authSession"].user.id,
          category: "BOOKING",
          entityType: "BOOKING_TAG",
          entityId: id.data,
          action: "BOOKING_TAG_DELETED",
          detail: JSON.stringify({ reason: "Booking tag deleted", before }),
        },
      });
      return { id: before.id, deactivated: false };
    });
    response.status(200).json({ data: { success: true, id: result.id, deactivated: result.deactivated } });
  } catch (error) { next(error); }
});

export const partnerBookingTagRoutes=Router();
partnerBookingTagRoutes.use(requireRole("PARTNER_ADMIN"));
partnerBookingTagRoutes.get("/", async (request, response, next) => {
  try {
    const rows = await database.bookingTag.findMany({ select: { id: true, label: true, isActive: true }, orderBy: { label: "asc" } });
    response.json({ data: await localizedTags(rows, requestedBusinessLocale(request.query["locale"], request.headers.cookie)) });
  } catch (error) { next(error); }
});
