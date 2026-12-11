import { createPrivateKey } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { GithubConfig } from "./adapters/github-client.js";
import type { SshConfig } from "./adapters/ssh-client.js";
import { DEFAULT_BUILD_TIMEOUT_MS, DEFAULT_DEPLOY_TIMEOUT_MS, type DeployConfig } from "./modules/deployments/deploy-orchestrator.js";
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

export class StartupConfigError extends Error {}

function configValues<S extends z.ZodType>(schema: S) {
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
    throw new StartupConfigError(`Configure as variáveis ausentes ou inválidas: ${fields.join(", ")}.`);
  }
  return result.data;
}

function readKey(path: string, variable: string) {
  try {
    return readFileSync(resolve(apiRoot, path));
  } catch {
    throw new StartupConfigError(`Não foi possível ler o arquivo configurado em ${variable}.`);
  }
}

function githubConfig(): GithubConfig | undefined {
  if (!Object.keys(githubEnvSchema.shape).some((key) => process.env[key])) return undefined;
  const env = configValues(githubEnvSchema);
  let privateKey;
  try {
    privateKey = createPrivateKey(readKey(env.GITHUB_PRIVATE_KEY_PATH, "GITHUB_PRIVATE_KEY_PATH"));
  } catch {
    throw new StartupConfigError("Configure uma chave RSA válida em GITHUB_PRIVATE_KEY_PATH.");
  }
  if (privateKey.asymmetricKeyType !== "rsa") throw new StartupConfigError("A chave do GitHub App precisa ser RSA.");
  return {
    appId: env.GITHUB_APP_ID,
    slug: env.GITHUB_APP_SLUG,
    clientId: env.GITHUB_CLIENT_ID,
    clientSecret: env.GITHUB_CLIENT_SECRET,
    callbackUrl: env.GITHUB_CALLBACK_URL,
    privateKey,
  };
}

const deployEnvSchema = z.object({
  SSH_HOST: z.string().regex(/^[A-Za-z0-9:.][A-Za-z0-9.:-]{0,252}$/),
  SSH_PORT: portSchema,
  SSH_USER: z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,31}$/),
  SSH_KEY_PATH: z.string().min(1),
  SSH_HOST_FINGERPRINT: z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}$/),
  GHCR_NAMESPACE: z.string().max(39).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  GHCR_USERNAME: z.string().max(39).regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/),
  GHCR_READ_TOKEN: z.string().regex(/^ghp_[A-Za-z0-9]+$/),
  GITHUB_REPO_OWNER: z.string().max(39).regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/),
  GITHUB_REPO_NAME: z.string().max(100).regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/),
  GITHUB_INSTALLATION_ID: z.string().regex(/^[1-9][0-9]{0,18}$/),
  GITHUB_WORKFLOW_ID: z.string().regex(/^(?:[1-9][0-9]*|[A-Za-z0-9][A-Za-z0-9_.-]*\.ya?ml)$/),
  BUILD_WORKFLOW_REF: z.string().max(255).regex(/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/),
  BUILD_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(120).optional(),
  DEPLOY_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(30).optional(),
});

function deploymentConfig(): { deploy: DeployConfig; ssh: SshConfig } {
  const env = configValues(deployEnvSchema);
  return {
    deploy: {
      workflow: {
        owner: env.GITHUB_REPO_OWNER, repo: env.GITHUB_REPO_NAME, workflow: env.GITHUB_WORKFLOW_ID,
        ref: env.BUILD_WORKFLOW_REF, installationId: BigInt(env.GITHUB_INSTALLATION_ID),
      },
      namespace: env.GHCR_NAMESPACE,
      buildTimeoutMs: env.BUILD_TIMEOUT_MINUTES === undefined ? DEFAULT_BUILD_TIMEOUT_MS : env.BUILD_TIMEOUT_MINUTES * 60_000,
      deployTimeoutMs: env.DEPLOY_TIMEOUT_MINUTES === undefined ? DEFAULT_DEPLOY_TIMEOUT_MS : env.DEPLOY_TIMEOUT_MINUTES * 60_000,
    },
    ssh: {
      host: env.SSH_HOST, port: env.SSH_PORT, user: env.SSH_USER, privateKey: readKey(env.SSH_KEY_PATH, "SSH_KEY_PATH"),
      fingerprint: env.SSH_HOST_FINGERPRINT, ghcrUsername: env.GHCR_USERNAME, ghcrReadToken: env.GHCR_READ_TOKEN,
    },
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
  if (!masterKey) throw new StartupConfigError("Configure ENV_VAR_MASTER_KEY para executar deploys.");
  const github = githubConfig();
  if (!github) throw new StartupConfigError("Configure as credenciais do GitHub App para executar deploys.");
  return {
    databaseUrl: url,
    secret,
    port: portSchema.parse(process.env.API_PORT || "3000"),
    github,
    envVarMasterKey: parseEnvVarMasterKey(masterKey),
    ...deploymentConfig(),
  };
}
