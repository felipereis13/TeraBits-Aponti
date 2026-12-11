import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { BuildInputs } from "../src/adapters/github-client.js";
import { SshClient, type RegistryAccess, type SshConfig } from "../src/adapters/ssh-client.js";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database.js";
import {
  DEFAULT_BUILD_TIMEOUT_MS, DEFAULT_DEPLOY_TIMEOUT_MS, DeployOrchestrator, type WorkflowClient,
} from "../src/modules/deployments/deploy-orchestrator.js";
import { DeploymentsRepository } from "../src/modules/deployments/deployments.repository.js";
import { EnvVarCrypto, parseEnvVarMasterKey } from "../src/modules/env-vars/env-var-crypto.js";
import { ProjectsRepository } from "../src/modules/projects/projects.repository.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const prefix = `terabits-vps-test-${randomUUID()}`;
const good = `${prefix}:good`;
const broken = `${prefix}:broken`;
const signature = randomUUID();
const workflowConfig = {
  workflow: { owner: "terabits", repo: "terabits", workflow: "build.yml", ref: "develop", installationId: 1n },
  namespace: "terabits", buildTimeoutMs: DEFAULT_BUILD_TIMEOUT_MS, deployTimeoutMs: DEFAULT_DEPLOY_TIMEOUT_MS,
};
const secret = new TextEncoder().encode(process.env.JWT_SECRET);
const key = parseEnvVarMasterKey(process.env.ENV_VAR_MASTER_KEY ?? "");
let db: ReturnType<typeof createDatabase>;
let vps: SshClient;
let sshConfig: SshConfig;
let app: Awaited<ReturnType<typeof createApp>>;
const images = new Map<string, string>();
const runs = new Map<bigint, BuildInputs>();
let next = 0n;
const github: WorkflowClient = {
  async dispatchBuild(_config, inputs) { runs.set(++next, inputs); return next; },
  async findBuildRun() { return null; },
  async buildRun(_config, id) {
    return { id: Number(id), display_title: `Build ${runs.get(id)?.tag}`, status: "completed", conclusion: "success" };
  },
  async hasLanguageFailure() { return false; },
};

function docker(args: string[], input?: string) {
  return execFileSync("docker", ["compose", "exec", "-T", "vps-simulada", "docker", ...args],
    { cwd: root, encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] }).trim();
}

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Configure ${name} para os testes da VPS simulada.`);
  return value;
}

beforeAll(async () => {
  const database = env("TERABITS_TEST_DATABASE_URL");
  if (!/^\/terabits_test_[a-f0-9]{32}$/.test(new URL(database).pathname)) throw new Error("Use o banco isolado de testes.");
  sshConfig = {
    host: "127.0.0.1", port: Number(env("TERABITS_TEST_SSH_PORT")), user: env("TERABITS_TEST_SSH_USER"),
    privateKey: readFileSync(env("TERABITS_TEST_SSH_KEY_PATH")), fingerprint: env("TERABITS_TEST_SSH_HOST_FINGERPRINT"),
    ghcrUsername: "unused", ghcrReadToken: "unused",
  };
  const registry: RegistryAccess = {
    async login() {},
    async pull(session, directory, image) {
      const fixture = images.get(image);
      if (!fixture) throw new Error("A tag de teste não foi preparada.");
      expect(await session.run(["stat", "-c", "%a", posix.join(posix.dirname(directory), ".env")])).toBe("600");
      await session.run(["docker", "tag", fixture, image]);
    },
  };
  vps = new SshClient(sshConfig, registry);
  db = createDatabase(database);
  app = await createApp(db, secret, undefined, key, vps);

  const launch = 'test -n "$TEST_VAR" && test "$PORT" = "$SERVER_PORT" && mkdir -p /tmp/www && echo configured >/tmp/www/index.html && exec httpd -f -p "$PORT" -h /tmp/www';
  docker(["build", "-t", good, "-"], `FROM busybox:1.37\nCMD ${JSON.stringify(["sh", "-ec", launch])}\n`);
  docker(["build", "-t", broken, "-"], 'FROM busybox:1.37\nCMD ["sh","-c","exit 3"]\n');
});

afterAll(async () => {
  for (const image of [...images.keys(), good, broken]) {
    try { docker(["image", "rm", image]); } catch { /* Fixture absent or still in use after a test error. */ }
  }
  await db?.$disconnect();
});

it("ativa o candidato, mantém o anterior em falha, protege a exclusão ativa e libera a porta após limpeza", async () => {
  const credentials = { email: "vps@example.test", password: "Senha-de-teste-vps-123" };
  const { body } = await request(app).post("/auth/register").send(credentials).expect(201);
  const login = await request(app).post("/auth/login").send(credentials).expect(200);
  const token = String(login.body.token);
  const userId = String(body.id);
  await db.githubConnection.create({ data: { userId, installationId: 1n, accountLogin: "tests" }, select: { userId: true } });
  const projects = new ProjectsRepository(db);
  const settings = {
    nome: "VPS", repositorio: "tests/app", branch: "main", tipo: "NODE" as const,
    portaInterna: 3000, pastaRaiz: null, comandoDeInicio: null, pastaDeSaida: null,
  };
  const created = await projects.create(userId, settings);
  if (created.status !== "created") throw new Error("Projeto de teste não foi criado.");
  const project = created.project;
  const url = `/projects/${project.id}`;
  const current = `terabits-${project.id}`;
  const worker = new DeployOrchestrator(new DeploymentsRepository(db), github, vps, new EnvVarCrypto(key), workflowConfig);
  try {
    await request(app).put(`${url}/env-vars`).auth(token, { type: "bearer" })
      .send({ key: "TEST_VAR", value: signature }).expect(200);
    async function deploy(fixture: string) {
      const attempt = await request(app).post(`${url}/deploy`).auth(token, { type: "bearer" }).expect(202);
      images.set(`ghcr.io/terabits/project-${project.id}:${attempt.body.imageTag}`, fixture);
      await request(app).delete(url).auth(token, { type: "bearer" }).expect(409);
      for (let index = 0; index < 3; index++) await worker.poll();
      const status = await request(app).get(`${url}/deployments/status`).auth(token, { type: "bearer" }).expect(200);
      return { attempt: status.body.atual, online: status.body.online };
    }
    const online = await deploy(good);
    expect(online.attempt.status).toBe("ONLINE");
    const response = () => fetch(`http://127.0.0.1:${project.portaExterna}/`, { signal: AbortSignal.timeout(5_000) });
    expect(await (await response()).text()).toContain("configured");
    const flags = docker(["inspect", "--format", "{{.HostConfig.RestartPolicy.Name}} {{.HostConfig.Memory}}", current]);
    expect(flags).toBe("unless-stopped 536870912");
    expect(docker(["logs", current])).not.toContain(signature);
    expect(docker(["top", current])).not.toContain(signature);
    const second = await deploy(good);
    expect(second.attempt.status).toBe("ONLINE");
    expect(docker(["inspect", "--format", "{{.State.Running}}", `${current}-backup`])).toBe("false");
    const failed = await deploy(broken);
    expect(failed.attempt.status).toBe("FAILED");
    expect(failed.online.id).toBe(second.attempt.id);
    expect(await (await response()).text()).toContain("configured");

    const interrupted = await request(app).post(`${url}/deploy`).auth(token, { type: "bearer" }).expect(202);
    await worker.poll();
    await worker.poll();
    docker(["rm", "-f", `${current}-backup`]);
    docker(["rename", current, `${current}-backup`]);
    docker(["stop", `${current}-backup`]);
    const restarted = new DeployOrchestrator(new DeploymentsRepository(db), github, vps, new EnvVarCrypto(key), workflowConfig);
    await restarted.start();
    try {
      for (let i = 0; i < 50; i++) {
        const status = await request(app).get(`${url}/deployments/status`).auth(token, { type: "bearer" }).expect(200);
        if (status.body.atual.status === "FAILED") break;
        await sleep(200);
      }
      const result = await request(app).get(`${url}/deployments/status`).auth(token, { type: "bearer" }).expect(200);
      expect(result.body.atual).toMatchObject({ id: interrupted.body.id, status: "FAILED", motivoDaFalha: "interrompido" });
      expect(await (await response()).text()).toContain("configured");
    } finally {
      await restarted.stop();
    }

    const wrongHost = new SshClient({ ...sshConfig, fingerprint: "SHA256:" + "A".repeat(43) });
    const disconnected = await createApp(db, secret, undefined, key, wrongHost);
    const refused = await request(disconnected).delete(url).auth(token, { type: "bearer" }).expect(409);
    expect(refused.body.error.code).toBe("PROJECT_SSH_CLEANUP_FAILED");
    expect(await (await response()).text()).toContain("configured");
    await request(app).delete(url).auth(token, { type: "bearer" }).expect(204);
    await request(app).get(url).auth(token, { type: "bearer" }).expect(404);
    const remaining = docker(["ps", "-a", "--filter", `name=${current}`, "--format", "{{.Names}}"]);
    expect(remaining).toBe("");
    const replacement = await projects.create(userId, settings);
    expect(replacement).toMatchObject({ status: "created", project: { portaExterna: project.portaExterna } });
  } finally {
    await vps.remove(project.id).catch(() => undefined);
  }
});
