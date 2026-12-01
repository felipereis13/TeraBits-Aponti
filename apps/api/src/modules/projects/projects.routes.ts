import { Router } from "express";
import type { AuthService } from "../auth/auth.service.js";
import { authenticate } from "../auth/authenticate.js";
import { projectsController } from "./projects.controller.js";
import type { ProjectsService } from "./projects.service.js";

export function createProjectRoutes(auth: AuthService, projects: ProjectsService) {
  const router = Router();
  const controller = projectsController(projects);
  const requireAuth = authenticate(auth);
  router.get("/project-types", controller.types);
  router.get("/projects", requireAuth, controller.list);
  router.post("/projects", requireAuth, controller.create);
  router.get("/projects/:projectId", requireAuth, controller.find);
  router.patch("/projects/:projectId", requireAuth, controller.update);
  router.delete("/projects/:projectId", requireAuth, controller.remove);
  return router;
}
