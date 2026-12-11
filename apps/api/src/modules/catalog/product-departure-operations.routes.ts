import { Router } from "express";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";
import {
  ProductDepartureOperationsService,
  DepartureOperationsError,
} from "./product-departure-operations.service.js";

const service = new ProductDepartureOperationsService();
export const productDepartureOperationsRoutes = Router();
productDepartureOperationsRoutes.use(requireRole("PLATFORM_ADMIN"));

const date = z.iso.date();
const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);

productDepartureOperationsRoutes.post("/products/:productId/departures/cancel-preflight", async (request, response, next) => {
  try {
    const productId = z.uuid().safeParse(request.params["productId"]);
    const body = z.object({
      serviceDate: date,
      localTime: time.nullable(),
    }).strict().safeParse(request.body);

    if (!productId.success || !body.success) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "A valid product id, service date and tour time slot are required." });
      return;
    }

    const data = await service.cancelPreflight(productId.data, body.data.serviceDate, body.data.localTime);
    response.status(200).json({ data });
  } catch (error) {
    if (error instanceof DepartureOperationsError) {
      response.status(400).json({ error: "OPERATION_FAILED", message: error.message });
      return;
    }
    next(error);
  }
});

productDepartureOperationsRoutes.post("/products/:productId/departures/cancel", async (request, response, next) => {
  try {
    const productId = z.uuid().safeParse(request.params["productId"]);
    const body = z.object({
      serviceDate: date,
      localTime: time.nullable(),
      reason: z.string().trim().min(5).max(500),
      confirm: z.boolean(),
      previewToken: z.string().regex(/^[a-f0-9]{64}$/),
    }).strict().safeParse(request.body);

    const session = response.locals["authSession"] as RequestSession;
    if (!productId.success || !body.success || !session?.user.id) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "A product id, service date, tour time slot, cancellation reason and confirmation are required." });
      return;
    }

    if (!body.data.confirm) {
      response.status(400).json({ error: "CONFIRMATION_REQUIRED", message: "Tour Time Slot cancellation requires explicit confirmation." });
      return;
    }

    const data = await service.cancelDeparture(productId.data, body.data.serviceDate, body.data.localTime, body.data.reason, session.user.id, body.data.previewToken);
    response.status(200).json({ data });
  } catch (error) {
    if (error instanceof DepartureOperationsError) {
      response.status(400).json({ error: "OPERATION_FAILED", message: error.message });
      return;
    }
    next(error);
  }
});

productDepartureOperationsRoutes.post("/products/:productId/departures/move-preflight", async (request, response, next) => {
  try {
    const productId = z.uuid().safeParse(request.params["productId"]);
    const body = z.object({
      fromDate: date,
      fromTime: time.nullable(),
      toDate: date,
      toTime: time.nullable(),
    }).strict().safeParse(request.body);

    if (!productId.success || !body.success) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "A valid product id, source date/time and target date/time are required." });
      return;
    }

    const data = await service.movePreflight(productId.data, body.data.fromDate, body.data.fromTime, body.data.toDate, body.data.toTime);
    response.status(200).json({ data });
  } catch (error) {
    if (error instanceof DepartureOperationsError) {
      response.status(400).json({ error: "OPERATION_FAILED", message: error.message });
      return;
    }
    next(error);
  }
});

productDepartureOperationsRoutes.post("/products/:productId/departures/move", async (request, response, next) => {
  try {
    const productId = z.uuid().safeParse(request.params["productId"]);
    const body = z.object({
      fromDate: date,
      fromTime: time.nullable(),
      toDate: date,
      toTime: time.nullable(),
      reason: z.string().trim().min(5).max(500),
      confirm: z.boolean(),
      previewToken: z.string().regex(/^[a-f0-9]{64}$/),
    }).strict().safeParse(request.body);

    const session = response.locals["authSession"] as RequestSession;
    if (!productId.success || !body.success || !session?.user.id) {
      response.status(400).json({ error: "VALIDATION_ERROR", message: "A valid product id, source and target date/time, reason and confirmation are required." });
      return;
    }

    if (!body.data.confirm) {
      response.status(400).json({ error: "CONFIRMATION_REQUIRED", message: "Moving tour time slot bookings requires explicit confirmation." });
      return;
    }

    const data = await service.moveDeparture(
      productId.data,
      body.data.fromDate,
      body.data.fromTime,
      body.data.toDate,
      body.data.toTime,
      body.data.reason,
      session.user.id,
      body.data.previewToken
    );
    response.status(200).json({ data });
  } catch (error) {
    if (error instanceof DepartureOperationsError) {
      response.status(400).json({ error: "OPERATION_FAILED", message: error.message });
      return;
    }
    next(error);
  }
});
