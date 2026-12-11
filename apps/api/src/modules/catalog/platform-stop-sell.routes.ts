import { Router } from "express";
import * as z from "zod";

import { requireRole, type RequestSession } from "../../authorization.js";
import { PlatformStopSellService, PlatformStopSellError } from "./platform-stop-sell.service.js";

const service = new PlatformStopSellService();
export const platformStopSellRoutes = Router();
platformStopSellRoutes.use(requireRole("PLATFORM_ADMIN"));

const date = z.iso.date();

platformStopSellRoutes.get("/platform-date-stop-sells", async (_request, response, next) => {
  try {
    const data = await service.list();
    response.status(200).json({ data });
  } catch (error) {
    next(error);
  }
});

platformStopSellRoutes.post("/platform-date-stop-sells", async (request, response, next) => {
  try {
    const body = z.object({
      serviceDate: date,
      reason: z.string().trim().min(5).max(500),
    }).strict().safeParse(request.body);

    const session = response.locals["authSession"] as RequestSession;
    if (!body.success || !session?.user.id) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "A valid service date (YYYY-MM-DD) and reason (5-500 chars) are required.",
      });
      return;
    }

    const data = await service.create(body.data.serviceDate, body.data.reason, session.user.id);
    response.status(201).json({ data });
  } catch (error) {
    if (error instanceof PlatformStopSellError) {
      response.status(400).json({ error: "STOP_SELL_CONFLICT", message: error.message });
      return;
    }
    next(error);
  }
});

platformStopSellRoutes.delete("/platform-date-stop-sells/:serviceDate", async (request, response, next) => {
  try {
    const serviceDate = date.safeParse(request.params["serviceDate"]);
    const session = response.locals["authSession"] as RequestSession;
    if (!serviceDate.success || !session?.user.id) {
      response.status(400).json({
        error: "VALIDATION_ERROR",
        message: "A valid service date (YYYY-MM-DD) is required.",
      });
      return;
    }

    await service.remove(serviceDate.data, session.user.id);
    response.status(200).json({ data: { serviceDate: serviceDate.data, removed: true } });
  } catch (error) {
    if (error instanceof PlatformStopSellError) {
      response.status(400).json({ error: "STOP_SELL_CONFLICT", message: error.message });
      return;
    }
    next(error);
  }
});
