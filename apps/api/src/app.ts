import { randomUUID } from "node:crypto";
import { argon2id, hash } from "argon2";
import express from "express";
import type { GithubClient } from "./adapters/github-client.js";
import { DomainError } from "./errors/domain.error.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { errorHandler } from "./middleware/error-handler.js";
import { createAuthRoutes } from "./modules/auth/auth.routes.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { LoginRateLimitRepository } from "./modules/auth/login-rate-limit.repository.js";
import { UserRepository } from "./modules/auth/user.repository.js";
import type { DeploymentVps } from "./modules/deployments/deploy-orchestrator.js";
import { DeploymentsRepository } from "./modules/deployments/deployments.repository.js";
import { createDeploymentRoutes } from "./modules/deployments/deployments.routes.js";
import { DeploymentsService } from "./modules/deployments/deployments.service.js";
import { EnvVarCrypto } from "./modules/env-vars/env-var-crypto.js";
import { EnvVarsRepository } from "./modules/env-vars/env-vars.repository.js";
import { createEnvVarRoutes } from "./modules/env-vars/env-vars.routes.js";
import { EnvVarsService } from "./modules/env-vars/env-vars.service.js";
import { GithubRepository } from "./modules/github/github.repository.js";
import { createGithubRoutes } from "./modules/github/github.routes.js";
import { GithubService } from "./modules/github/github.service.js";
import { HealthRepository } from "./modules/health/health.repository.js";
import { createHealthRoutes } from "./modules/health/health.routes.js";
import { HealthService } from "./modules/health/health.service.js";
import { ProjectsRepository } from "./modules/projects/projects.repository.js";
import { createProjectRoutes } from "./modules/projects/projects.routes.js";
import { ProjectsService } from "./modules/projects/projects.service.js";

export async function createApp(
  db: PrismaClient, secret: Uint8Array, githubClient?: GithubClient, envVarMasterKey?: Uint8Array,
  vps?: Pick<DeploymentVps, "remove" | "logs">,
) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use(express.json({ limit: "16kb" }));

  const dummyHash = await hash(randomUUID(), { type: argon2id });
  const auth = new AuthService(new UserRepository(db), new LoginRateLimitRepository(db), secret, dummyHash);
  const health = new HealthService(new HealthRepository(db));
  const github = new GithubService(new GithubRepository(db), githubClient);
  const projects = new ProjectsService(new ProjectsRepository(db), github, vps);
  const envVarCrypto = envVarMasterKey ? new EnvVarCrypto(envVarMasterKey) : undefined;
  const envVars = new EnvVarsService(new EnvVarsRepository(db), envVarCrypto);
  app.use(createHealthRoutes(health));
  app.use(createAuthRoutes(auth));
  app.use(createGithubRoutes(auth, github));
  app.use(createProjectRoutes(auth, projects));
  app.use(createDeploymentRoutes(auth, new DeploymentsService(new DeploymentsRepository(db), vps, githubClient)));
  app.use(createEnvVarRoutes(auth, envVars));
  app.use((_req, _res, next) => next(new DomainError("NOT_FOUND", "Rota não encontrada.")));
  app.use(errorHandler);
  return app;
}
