import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { requireRole } from "../../authorization.js";
import {
  ProductPartnerSimulationService,
  ProductPartnerSimulationError,
} from "./product-partner-simulation.service.js";

export const productPartnerSimulationRoutes = Router();
productPartnerSimulationRoutes.use(requireRole("PLATFORM_ADMIN"));

const uuid = z.string().uuid();

const simulationBodySchema = z
  .object({
    partnerCompanyId: uuid,
    serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    departureLocalTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
    guestLanguageCode: z.string().min(2).max(10).nullable().optional(),
    adultCount: z.number().int().min(0).max(100).default(1),
    childCount: z.number().int().min(0).max(100).default(0),
    infantCount: z.number().int().min(0).max(100).default(0),
    requestedCapacityUnits: z.number().int().min(0).max(100).nullable().optional(),
    selectedOptionChoiceIds: z.array(uuid).default([]),
    selectedOptionQuantities: z.record(uuid, z.number().int().positive()).optional(),
    selectedOptionPassengerQuantities: z.record(uuid, z.record(z.string(), z.number().int().min(0))).optional(),
    settlementCurrencyCode: z.string().min(3).max(3).nullable().optional(),
    promotionCode: z.string().trim().max(50).nullable().optional(),
    rehearsalMode: z.boolean().optional(),
  })
  .strict();

const service = new ProductPartnerSimulationService();

productPartnerSimulationRoutes.post(
  "/products/:productId/partner-simulation",
  async (request: Request, response: Response, next: NextFunction) => {
    const id = uuid.safeParse(request.params["productId"]);
    const body = simulationBodySchema.safeParse(request.body);

    if (!id.success) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid tour ID." });
      return;
    }

    if (!body.success) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Invalid simulation inputs.",
        details: body.error.flatten(),
      });
      return;
    }

    try {
      const result = await service.simulate({
        productId: id.data,
        partnerCompanyId: body.data.partnerCompanyId,
        serviceDate: body.data.serviceDate,
        departureLocalTime: body.data.departureLocalTime,
        guestLanguageCode: body.data.guestLanguageCode,
        adultCount: body.data.adultCount,
        childCount: body.data.childCount,
        infantCount: body.data.infantCount,
        requestedCapacityUnits: body.data.requestedCapacityUnits,
        selectedOptionChoiceIds: body.data.selectedOptionChoiceIds,
        selectedOptionQuantities: body.data.selectedOptionQuantities,
        selectedOptionPassengerQuantities: body.data.selectedOptionPassengerQuantities,
        settlementCurrencyCode: body.data.settlementCurrencyCode,
        promotionCode: body.data.promotionCode,
        rehearsalMode: body.data.rehearsalMode,
      });
      response.status(200).json({ data: result });
    } catch (error) {
      if (error instanceof ProductPartnerSimulationError) {
        response.status(error.code).json({
          error: error.code === 404 ? "NOT_FOUND" : "SIMULATION_ERROR",
          message: error.message,
        });
        return;
      }
      next(error);
    }
  }
);
