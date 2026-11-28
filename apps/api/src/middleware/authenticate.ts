import type { RequestHandler } from "express";
import { ApiError } from "../errors.js";
import type { AuthService } from "../services/auth.js";

export function authenticate(auth: AuthService): RequestHandler {
  return async (req, res, next) => {
    const bearer = /^Bearer (\S+)$/i.exec(req.get("Authorization") ?? "");
    if (!bearer) throw new ApiError(401, "UNAUTHORIZED", "Autenticação necessária.");
    res.locals.userId = await auth.verifyToken(bearer[1]);
    next();
  };
}
