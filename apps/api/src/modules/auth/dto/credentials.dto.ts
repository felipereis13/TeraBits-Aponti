import { z } from "zod";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const loginSchema = z.object({ email, password: z.string().min(1).max(128) });
export type LoginDto = z.infer<typeof loginSchema>;

export const registerSchema = loginSchema.extend({ password: z.string().min(8).max(128) });
export type RegisterDto = z.infer<typeof registerSchema>;
