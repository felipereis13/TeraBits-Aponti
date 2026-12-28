import type { ErrorRequestHandler } from "express";
import { DomainError, type DomainErrorCode } from "../errors/domain.error.js";
import { toErrorResponse } from "./error.mapper.js";

const domainStatus: Record<DomainErrorCode, number> = {
  DATABASE_UNAVAILABLE: 503,
  DEPLOYMENT_ACTIVE: 409,
  EMAIL_ALREADY_REGISTERED: 409,
  ENV_VAR_ENCRYPTION_UNAVAILABLE: 503,
  GITHUB_AMBIGUOUS_INSTALLATION: 409,
  GITHUB_INSTALLATION_FORBIDDEN: 403,
  GITHUB_INVALID_STATE: 400,
  GITHUB_NOT_CONNECTED: 409,
  GITHUB_UNAVAILABLE: 503,
  GITHUB_UPSTREAM_ERROR: 502,
  INVALID_CREDENTIALS: 401,
  INVALID_INPUT: 400,
  LOGIN_RATE_LIMITED: 429,
  NOT_FOUND: 404,
  PROJECT_CHANGED: 409,
  PROJECT_LIMIT_REACHED: 409,
  PROJECT_PORTS_EXHAUSTED: 409,
  LOGS_UNAVAILABLE: 502,
  PROJECT_SSH_CLEANUP_FAILED: 409,
  UNAUTHORIZED: 401,
};

function describeFailure(error: unknown) {
  if (error instanceof DomainError) {
    return { status: domainStatus[error.code], code: error.code, message: error.message };
  }
  if (error && typeof error === "object" && "type" in error) {
    if (error.type === "entity.parse.failed") {
      return { status: 400, code: "INVALID_INPUT", message: "Envie um corpo JSON válido." };
    }
    if (error.type === "entity.too.large") {
      return { status: 413, code: "PAYLOAD_TOO_LARGE", message: "O corpo da requisição é muito grande." };
    }
  }
  console.error("Erro interno da API.");
  return { status: 500, code: "INTERNAL_ERROR", message: "Erro interno da API." };
}

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(new Error("Erro interno da API."));
    return;
  }

  const { status, code, message } = describeFailure(error);
  if (status === 429) res.setHeader("Retry-After", "60");
  res.status(status).json(toErrorResponse(code, message));
};
