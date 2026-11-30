import { Router } from "express";
import { healthController } from "./health.controller.js";
import type { HealthService } from "./health.service.js";

export function createHealthRoutes(health: HealthService) {
  const router = Router();
  router.get("/health", healthController(health));
  return router;
}
