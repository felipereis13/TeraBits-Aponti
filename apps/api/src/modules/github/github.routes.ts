import { Router } from "express";
import type { AuthService } from "../auth/auth.service.js";
import { authenticate } from "../auth/authenticate.js";
import { githubController } from "./github.controller.js";
import type { GithubService } from "./github.service.js";

export function createGithubRoutes(auth: AuthService, github: GithubService) {
  const router = Router();
  const controller = githubController(github);
  const requireAuth = authenticate(auth);

  router.use("/github", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.post("/github/install", requireAuth, controller.install);
  router.post("/github/authorize", requireAuth, controller.authorize);
  router.post("/github/callback", requireAuth, controller.callback);
  router.get("/github/connection", requireAuth, controller.connection);
  router.get("/github/repositories", requireAuth, controller.repositories);
  router.get("/github/repositories/:owner/:repo/branches", requireAuth, controller.branches);
  return router;
}
