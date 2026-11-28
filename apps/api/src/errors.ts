import type { ErrorRequestHandler } from "express";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(new Error("Erro interno da API."));
    return;
  }

  let failure: ApiError;
  if (error instanceof ApiError) {
    failure = error;
  } else if (error && typeof error === "object" && "type" in error && error.type === "entity.parse.failed") {
    failure = new ApiError(400, "INVALID_INPUT", "Envie um corpo JSON válido.");
  } else if (error && typeof error === "object" && "type" in error && error.type === "entity.too.large") {
    failure = new ApiError(413, "PAYLOAD_TOO_LARGE", "O corpo da requisição é muito grande.");
  } else {
    console.error("Erro interno da API.");
    failure = new ApiError(500, "INTERNAL_ERROR", "Erro interno da API.");
  }

  if (failure.status === 429) res.setHeader("Retry-After", "60");
  res.status(failure.status).json({ error: { code: failure.code, message: failure.message } });
};
