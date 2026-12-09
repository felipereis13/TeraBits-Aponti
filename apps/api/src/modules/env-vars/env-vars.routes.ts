import { Router } from "express";
import type { AuthService } from "../auth/auth.service.js";
import { authenticate } from "../auth/authenticate.js";
import { envVarsController } from "./env-vars.controller.js";
import type { EnvVarsService } from "./env-vars.service.js";

export function createEnvVarRoutes(auth: AuthService, envVars: EnvVarsService) {
  const router = Router();
  const controller = envVarsController(envVars);
  const requireAuth = authenticate(auth);
  router.get("/projects/:projectId/env-vars", requireAuth, controller.list);
  router.put("/projects/:projectId/env-vars", requireAuth, controller.upsert);
  router.get("/projects/:projectId/env-vars/:envVarId", requireAuth, controller.find);
  router.delete("/projects/:projectId/env-vars/:envVarId", requireAuth, controller.remove);
  return router;
}
