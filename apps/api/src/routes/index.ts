import { Router } from "express";
import { authController } from "../controllers/auth.js";
import { healthController } from "../controllers/health.js";
import { authenticate } from "../middleware/authenticate.js";
import type { AuthService } from "../services/auth.js";
import type { HealthService } from "../services/health.js";

export function createRoutes(auth: AuthService, health: HealthService) {
  const router = Router();
  const controller = authController(auth);
  router.get("/health", healthController(health));
  router.post("/auth/register", controller.register);
  router.post("/auth/login", controller.login);
  router.get("/me", authenticate(auth), controller.me);
  return router;
}
