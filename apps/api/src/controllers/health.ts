import type { RequestHandler } from "express";
import type { HealthService } from "../services/health.js";

export function healthController(health: HealthService): RequestHandler {
  return async (_req, res) => {
    await health.check();
    res.json({ status: "ok" });
  };
}
