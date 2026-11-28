import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const envPath = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envPath)) loadEnvFile(envPath);

const portSchema = z.coerce.number().int().min(1).max(65535);

export function databaseUrl(): string | undefined {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const { POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB } = process.env;
  if (!POSTGRES_USER || !POSTGRES_PASSWORD || !POSTGRES_DB) return undefined;
  const port = portSchema.parse(process.env.POSTGRES_PORT || "5432");
  const user = encodeURIComponent(POSTGRES_USER);
  const password = encodeURIComponent(POSTGRES_PASSWORD);
  const database = encodeURIComponent(POSTGRES_DB);
  return `postgresql://${user}:${password}@127.0.0.1:${port}/${database}`;
}

export function applicationConfig() {
  const url = databaseUrl();
  if (!url) throw new Error("Configure as credenciais do PostgreSQL.");

  const secret = new TextEncoder().encode(process.env.JWT_SECRET);
  if (secret.length < 32) throw new Error("JWT_SECRET precisa ter pelo menos 32 bytes.");

  return { databaseUrl: url, secret, port: portSchema.parse(process.env.API_PORT || "3000") };
}
