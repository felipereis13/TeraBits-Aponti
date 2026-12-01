import type { RequestHandler } from "express";
import { toHealthResponse } from "./health.mapper.js";
import type { HealthService } from "./health.service.js";

export function healthController(health: HealthService): RequestHandler {
  return async (_req, res) => {
    await health.check();
    res.json(toHealthResponse());
  };
}
