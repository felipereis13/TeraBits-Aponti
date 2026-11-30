import type { RequestHandler } from "express";
import { DomainError } from "../../errors/domain.error.js";
import type { AuthService } from "./auth.service.js";

export function authenticate(auth: AuthService): RequestHandler {
  return async (req, res, next) => {
    const bearer = /^Bearer (\S+)$/i.exec(req.get("Authorization") ?? "");
    if (!bearer) throw new DomainError("UNAUTHORIZED", "Autenticação necessária.");
    res.locals.userId = await auth.verifyToken(bearer[1]);
    next();
  };
}
