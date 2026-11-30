import type { RequestHandler } from "express";
import { z } from "zod";
import { ApiError } from "../errors.js";
import type { AuthService } from "../services/auth.js";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const credentials = z.object({ email, password: z.string().min(1).max(128) });
const registration = credentials.extend({ password: z.string().min(8).max(128) });

function parseCredentials(schema: typeof credentials, body: unknown) {
  const input = schema.safeParse(body);
  if (!input.success) throw new ApiError(400, "INVALID_INPUT", "E-mail ou senha fora do formato esperado.");
  return input.data;
}

export function authController(auth: AuthService) {
  const register: RequestHandler = async (req, res) => {
    const { email, password } = parseCredentials(registration, req.body);
    const user = await auth.register(email, password);
    res.status(201).json(user);
  };

  const login: RequestHandler = async (req, res) => {
    const { email, password } = parseCredentials(credentials, req.body);
    const token = await auth.login(email, password, req.ip ?? "unknown");
    res.json({ token });
  };

  const me: RequestHandler = async (_req, res) => {
    const user = await auth.profile(res.locals.userId);
    res.json(user);
  };

  return { register, login, me };
}
