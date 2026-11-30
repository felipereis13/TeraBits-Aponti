import { Router } from "express";
import { authController } from "./auth.controller.js";
import type { AuthService } from "./auth.service.js";
import { authenticate } from "./authenticate.js";

export function createAuthRoutes(auth: AuthService) {
  const router = Router();
  const controller = authController(auth);
  router.post("/auth/register", controller.register);
  router.post("/auth/login", controller.login);
  router.get("/me", authenticate(auth), controller.me);
  return router;
}
