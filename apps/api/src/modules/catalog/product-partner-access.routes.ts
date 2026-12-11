import { Router } from "express";
import { z } from "zod";
import { partnerRuleFingerprint } from "@fourth-piramida/access";
import { requireRole, type RequestSession } from "../../authorization.js";
import { database, databaseSchemaSql } from "../../database.js";
import { accessRulesInclude, groupAccessRules } from "./product-partner-access.js";
import { partnerAccessInputSchema, bookingDatesRangeSchema } from "./partner-date-rule.schemas.js";
import { readPartnerBookingDates } from "./partner-booking-dates.service.js";
export const productPartnerAccessRoutes = Router();
productPartnerAccessRoutes.use(requireRole("PLATFORM_ADMIN"));
productPartnerAccessRoutes.get("/products/:productId/access", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]);
  if (!id.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR"
    });
    return;
  }
  try {
    const product = await database.product.findUnique({
      where: {
        id: id.data
      },
      select: {
        updatedAt: true,
        partnerAccessMode: true,
        availabilityPolicy: {
          select: {
            localStartTime: true
          }
        },
        departureRules: {
          select: {
            localTime: true
          },
          orderBy: {
            localTime: "asc"
          }
        },
        accessRules: {
          include: accessRulesInclude,
          orderBy: {
            id: "asc"
          }
        }
      }
    });
    if (!product) {
      response.status(404).json({
        error: "PRODUCT_NOT_FOUND"
      });
      return;
    }
    const departureOptions = [
      ...new Set([
        ...(product.availabilityPolicy?.localStartTime ? [product.availabilityPolicy.localStartTime] : []),
        ...product.departureRules.map(d => d.localTime)
      ])
    ].sort();
    response.json({
      data: {
        mode: product.partnerAccessMode,
        version: product.updatedAt.toISOString(),
        rules: groupAccessRules(product.accessRules),
        departureOptions
      }
    });
  } catch (error) {
    next(error);
  }
});
productPartnerAccessRoutes.post("/products/:productId/access/preview", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]);
  const input = z.object({
    access: partnerAccessInputSchema,
    partnerCompanyId: z.uuid(),
    serviceFrom: z.iso.date(),
    serviceTo: z.iso.date()
  }).strict().safeParse(request.body);
  if (!id.success || !input.success || !bookingDatesRangeSchema.safeParse(input.data).success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "Check the partner, rules and date range."
    });
    return;
  }
  try {
    const result = await readPartnerBookingDates(id.data, input.data.partnerCompanyId, input.data.serviceFrom, input.data.serviceTo, input.data.access);
    if (!result) {
      response.status(404).json({
        error: "PRODUCT_OR_PARTNER_NOT_FOUND"
      });
      return;
    }
    response.setHeader("Cache-Control", "private, no-store");
    response.json({
      data: result
    });
  } catch (error) {
    next(error);
  }
});
productPartnerAccessRoutes.put("/products/:productId/access", async (request, response, next) => {
  const id = z.uuid().safeParse(request.params["productId"]),
    input = partnerAccessInputSchema.safeParse(request.body);
  if (!id.success || !input.success) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "Check access targets, weekdays and date ranges."
    });
    return;
  }
  try {
    const result = await database.$transaction(async tx => {
      await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(917311, 1)::text AS lock");
      await tx.$queryRawUnsafe("SELECT id FROM " + databaseSchemaSql + ".products WHERE id=$1::uuid FOR UPDATE", id.data);
      const prior = await tx.product.findUnique({
        where: {
          id: id.data
        },
        select: {
          updatedAt: true,
          partnerAccessMode: true
        }
      });
      if (!prior) return {
        error: "PRODUCT_NOT_FOUND",
        code: 404
      };
      if (input.data.expectedVersion && prior.updatedAt.toISOString() !== input.data.expectedVersion) return {
        error: "ACCESS_CHANGED",
        code: 409,
        message: "This tour changed. Reload access rules before saving."
      };
      const targets = input.data.rules.flatMap(rule => rule.targets);
      const groupIds = [...new Set(targets.flatMap(t => t.groupId ? [t.groupId] : []))];
      const partnerIds = [...new Set(targets.flatMap(t => t.partnerCompanyId ? [t.partnerCompanyId] : []))];
      if ((await tx.partnerGroup.count({
        where: {
          id: {
            in: groupIds
          },
          isArchived: false
        }
      })) !== groupIds.length || (await tx.partnerCompany.count({
        where: {
          id: {
            in: partnerIds
          }
        }
      })) !== partnerIds.length) return {
        error: "INVALID_ACCESS_TARGET",
        code: 409,
        message: "Select existing partners and active groups."
      };
      const before = await tx.productAccessRule.findMany({
        where: {
          productId: id.data
        },
        include: accessRulesInclude
      });
      await tx.productAccessRule.deleteMany({
        where: {
          productId: id.data
        }
      });
      await tx.productAccessSchedule.deleteMany({
        where: {
          productId: id.data
        }
      });
      for (const rule of input.data.rules) {
        const startDate = rule.startDate ? new Date(rule.startDate + "T00:00:00Z") : null;
        const endDate = rule.endDate ? new Date(rule.endDate + "T00:00:00Z") : null;
        const uniqueTargets = [...new Map(rule.targets.map(t => [t.target + ":" + (t.groupId ?? t.partnerCompanyId ?? ""), t])).values()];
        await tx.productAccessSchedule.create({
          data: {
            productId: id.data,
            effect: rule.effect,
            scheduleType: rule.scheduleType,
            weekdays: [...new Set(rule.weekdays)],
            dates: [...new Set(rule.dates)],
            extraDates: [...new Set(rule.extraDates)],
            departures: [...new Set(rule.departures ?? [])],
            startDate,
            endDate,
            rules: {
              create: uniqueTargets.map(t => ({
                ...t,
                productId: id.data,
                effect: rule.effect,
                startDate,
                endDate
              }))
            }
          }
        });
      }
      const product = await tx.product.update({
        where: {
          id: id.data
        },
        data: {
          partnerAccessMode: input.data.mode
        }
      });
      await tx.administrativeAuditEvent.create({
        data: {
          actorId: (response.locals["authSession"] as NonNullable<RequestSession>).user.id,
          category: "CATALOG",
          entityType: "PRODUCT",
          entityId: id.data,
          action: "PRODUCT_ACCESS_UPDATED",
          detail: JSON.stringify({
            reason: input.data.reason || "Product partner access rules updated",
            before: {
              mode: prior.partnerAccessMode,
              rules: groupAccessRules(before)
            },
            after: {
              mode: input.data.mode,
              rules: input.data.rules
            }
          })
        }
      });
      const fingerprints = input.data.rules.map(partnerRuleFingerprint);
      return {
        saved: true,
        version: product.updatedAt.toISOString(),
        warnings: fingerprints.filter((value, index) => fingerprints.indexOf(value) !== index).map(() => "An identical rule already exists.")
      };
    });
    if ("error" in result) {
      response.status(result.code ?? 409).json(result);
      return;
    }
    response.json({
      data: result
    });
  } catch (error) {
    next(error);
  }
});
