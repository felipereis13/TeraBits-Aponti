import type { RequestHandler } from "express";
import { DomainError } from "../../errors/domain.error.js";
import { toAuthResponse, toProfileResponse } from "./auth.mapper.js";
import type { AuthService } from "./auth.service.js";
import { loginSchema, registerSchema, type LoginDto, type RegisterDto } from "./dto/credentials.dto.js";

function parseCredentials(schema: typeof loginSchema | typeof registerSchema, body: unknown): LoginDto | RegisterDto {
  const result = schema.safeParse(body);
  if (!result.success) throw new DomainError("INVALID_INPUT", "E-mail ou senha fora do formato esperado.");
  return result.data;
}

export function authController(auth: AuthService) {
  const register: RequestHandler = async (req, res) => {
    const { email, password } = parseCredentials(registerSchema, req.body);
    const user = await auth.register(email, password);
    res.status(201).json(toProfileResponse(user));
  };

  const login: RequestHandler = async (req, res) => {
    const { email, password } = parseCredentials(loginSchema, req.body);
    const token = await auth.login(email, password, req.ip ?? "unknown");
    res.json(toAuthResponse(token));
  };

  const me: RequestHandler = async (_req, res) => {
    const user = await auth.profile(res.locals.userId);
    res.json(toProfileResponse(user));
  };

  return { register, login, me };
}
