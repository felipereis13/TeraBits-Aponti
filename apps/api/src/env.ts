import { createPrivateKey } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { GithubConfig } from "./adapters/github-client.js";
import { parseEnvVarMasterKey } from "./modules/env-vars/env-var-crypto.js";

const envPath = fileURLToPath(new URL("../../../.env", import.meta.url));
const apiRoot = fileURLToPath(new URL("../", import.meta.url));
if (!process.env.TERABITS_TEST_DATABASE_URL && existsSync(envPath)) loadEnvFile(envPath);

const portSchema = z.coerce.number().int().min(1).max(65535);
const githubEnvSchema = z.object({
  GITHUB_APP_ID: z.string().regex(/^[1-9][0-9]*$/),
  GITHUB_APP_SLUG: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/),
  GITHUB_CLIENT_ID: z.string().regex(/^[A-Za-z0-9]+$/),
  GITHUB_CLIENT_SECRET: z.string().min(1),
  GITHUB_PRIVATE_KEY_PATH: z.string().min(1),
  GITHUB_CALLBACK_URL: z.url().refine((value) => {
    const url = new URL(value);
    const localHttp = url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    return (url.protocol === "https:" || localHttp) && url.pathname === "/github/callback"
      && !url.username && !url.password && !url.search && !url.hash;
  }),
});

function githubConfig(): GithubConfig | undefined {
  if (!Object.keys(githubEnvSchema.shape).some((key) => process.env[key])) return undefined;
  const env = githubEnvSchema.parse(process.env);
  const privateKey = createPrivateKey(readFileSync(resolve(apiRoot, env.GITHUB_PRIVATE_KEY_PATH)));
  if (privateKey.asymmetricKeyType !== "rsa") throw new Error("A chave do GitHub App precisa ser RSA.");
  return {
    appId: env.GITHUB_APP_ID,
    slug: env.GITHUB_APP_SLUG,
    clientId: env.GITHUB_CLIENT_ID,
    clientSecret: env.GITHUB_CLIENT_SECRET,
    callbackUrl: env.GITHUB_CALLBACK_URL,
    privateKey,
  };
}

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

  const masterKey = process.env.ENV_VAR_MASTER_KEY;
  return {
    databaseUrl: url,
    secret,
    port: portSchema.parse(process.env.API_PORT || "3000"),
    github: githubConfig(),
    envVarMasterKey: masterKey === undefined || masterKey === "" ? undefined : parseEnvVarMasterKey(masterKey),
  };
}
