import { randomUUID } from "node:crypto";
import { argon2id, hash } from "argon2";
import express from "express";
import { ApiError, errorHandler } from "./errors.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { HealthRepository } from "./repositories/health.js";
import { LoginRateLimitRepository } from "./repositories/login-rate-limit.js";
import { UserRepository } from "./repositories/users.js";
import { createRoutes } from "./routes/index.js";
import { AuthService } from "./services/auth.js";
import { HealthService } from "./services/health.js";

export async function createApp(db: PrismaClient, secret: Uint8Array) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use(express.json({ limit: "16kb" }));

  const dummyHash = await hash(randomUUID(), { type: argon2id });
  const auth = new AuthService(new UserRepository(db), new LoginRateLimitRepository(db), secret, dummyHash);
  const health = new HealthService(new HealthRepository(db));
  app.use(createRoutes(auth, health));
  app.use((_req, _res, next) => next(new ApiError(404, "NOT_FOUND", "Rota não encontrada.")));
  app.use(errorHandler);
  return app;
}
