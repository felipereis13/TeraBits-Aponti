import { Router } from "express";
import { authenticate } from "../auth/authenticate.js";
import type { AuthService } from "../auth/auth.service.js";
import { deploymentsController } from "./deployments.controller.js";
import type { DeploymentsService } from "./deployments.service.js";

export function createDeploymentRoutes(auth: AuthService, service: DeploymentsService) {
  const router = Router();
  const controller = deploymentsController(service);
  router.post("/projects/:projectId/deploy", authenticate(auth), controller.enqueue);
  router.get("/projects/:projectId/deployments/status", authenticate(auth), controller.status);
  return router;
}
