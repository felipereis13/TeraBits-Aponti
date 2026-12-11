import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuildInputs, WorkflowRun } from "../src/adapters/github-client.js";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database.js";
import {
  DEFAULT_BUILD_TIMEOUT_MS, DEFAULT_DEPLOY_TIMEOUT_MS, DeployOrchestrator, LANGUAGE_FAILURE,
  type DeploymentVps, type WorkflowClient,
} from "../src/modules/deployments/deploy-orchestrator.js";
import { DeploymentsRepository } from "../src/modules/deployments/deployments.repository.js";
import { EnvVarCrypto, parseEnvVarMasterKey } from "../src/modules/env-vars/env-var-crypto.js";

const tests = process.env.TERABITS_TEST_DATABASE_URL;
const secret = new TextEncoder().encode(process.env.JWT_SECRET);
const key = parseEnvVarMasterKey(process.env.ENV_VAR_MASTER_KEY ?? "");
const fields = ["finishedAt", "id", "imageTag", "motivoDaFalha", "startedAt", "status", "tipo"];
const cfg = {
  workflow: { owner: "terabits", repo: "terabits", workflow: "build.yml", ref: "develop", installationId: 909n },
  namespace: "terabits", buildTimeoutMs: DEFAULT_BUILD_TIMEOUT_MS, deployTimeoutMs: DEFAULT_DEPLOY_TIMEOUT_MS,
};
let db: ReturnType<typeof createDatabase>;
let app: Awaited<ReturnType<typeof createApp>>;
let github: WorkflowClient;
let orchestrator: DeployOrchestrator;
let dispatched: BuildInputs | undefined;
let run: WorkflowRun;

const unexpectedVpsCall = async () => { throw new Error("Este teste termina antes de acessar a VPS."); };
const vps: DeploymentVps = { activate: unexpectedVpsCall, recover: unexpectedVpsCall, remove: unexpectedVpsCall };

beforeAll(async () => {
  if (!tests || !/^\/terabits_test_[a-f0-9]{32}$/.test(new URL(tests).pathname)) {
    throw new Error("Execute npm test para criar o PostgreSQL isolado.");
  }
  db = createDatabase(tests);
  app = await createApp(db, secret, undefined, key);
});

beforeEach(async () => {
  await db.$transaction([db.user.deleteMany(), db.loginRateLimit.deleteMany()]);
  dispatched = undefined;
  run = { id: 123, display_title: "", status: "in_progress", conclusion: null };
  github = {
    dispatchBuild: vi.fn(async (_workflow, inputs) => { dispatched = inputs; return 123n; }),
    findBuildRun: vi.fn(async () => 123n),
    buildRun: vi.fn(async () => ({ ...run, display_title: `Build ${dispatched?.tag}` })),
    hasLanguageFailure: vi.fn(async () => true),
  };
  orchestrator = new DeployOrchestrator(new DeploymentsRepository(db), github, vps, new EnvVarCrypto(key), cfg);
});

afterAll(async () => { await db?.$disconnect(); });

async function user(name: string) {
  const credentials = { email: `${name}@example.test`, password: "Senha-de-teste-deploy-123" };
  const { body } = await request(app).post("/auth/register").send(credentials).expect(201);
  const login = await request(app).post("/auth/login").send(credentials).expect(200);
  return { id: String(body.id), token: String(login.body.token) };
}

async function project() {
  const owner = await user("alice");
  await db.githubConnection.create({
    data: { userId: owner.id, installationId: 101n, accountLogin: "alice" }, select: { userId: true },
  });
  const row = await db.project.create({
    data: { userId: owner.id, nome: "Node", repositorio: "alice/app", branch: "main", portaInterna: 3000, portaExterna: 4000 },
    select: { id: true },
  });
  return { token: owner.token, id: row.id, url: `/projects/${row.id}` };
}

describe("Deployments", () => {
  it("enfileira pela rota, expõe só os campos públicos e acompanha o build até DEPLOYING", async () => {
    const target = await project();
    const response = await request(app).post(`${target.url}/deploy`).auth(target.token, { type: "bearer" }).expect(202);
    expect(Object.keys(response.body).sort()).toEqual(fields);
    expect(response.body.status).toBe("QUEUED");
    await orchestrator.poll();
    expect(github.dispatchBuild).toHaveBeenCalledWith(cfg.workflow, {
      owner: "alice", repo: "app", ref: "main", tipo: "NODE", installationId: "101",
      imagem: `project-${target.id}`, tag: response.body.imageTag, pastaDeSaida: "", comandoDeInicio: "", pastaRaiz: "",
    });
    const status = () => request(app).get(`${target.url}/deployments/status`).auth(target.token, { type: "bearer" }).expect(200);
    expect((await status()).body.atual.status).toBe("BUILDING");
    run = { ...run, status: "completed", conclusion: "success" };
    await orchestrator.poll();
    const { body } = await status();
    expect(Object.keys(body).sort()).toEqual(["atual", "online"]);
    expect(body.atual.status).toBe("DEPLOYING");
    expect(body.online).toBeNull();
  });

  it("mantém apenas um deployment e um disparo para requisições concorrentes", async () => {
    const target = await project();
    const deploy = () => request(app).post(`${target.url}/deploy`).auth(target.token, { type: "bearer" }).expect(202);
    const [first, second] = await Promise.all([deploy(), deploy()]);
    expect(first.body.id).toBe(second.body.id);
    await Promise.all([orchestrator.poll(), orchestrator.poll()]);
    expect(github.dispatchBuild).toHaveBeenCalledTimes(1);
    expect(await db.deployment.count({ where: { projectId: target.id } })).toBe(1);
    await expect(db.deployment.create({
      data: { projectId: target.id, tipo: "ROLLBACK", imageTag: "rollback-index-test" },
      select: { id: true },
    })).rejects.toMatchObject({ code: "P2002" });
  });

  it("recupera disparo ambíguo pelo run-name sem reenviar e normaliza a falha de linguagem", async () => {
    const target = await project();
    const response = await request(app).post(`${target.url}/deploy`).auth(target.token, { type: "bearer" }).expect(202);
    vi.mocked(github.dispatchBuild).mockImplementationOnce(async (_workflow, inputs) => {
      dispatched = inputs;
      throw new Error("timeout");
    });
    await orchestrator.poll();
    const restarted = new DeployOrchestrator(new DeploymentsRepository(db), github, vps, new EnvVarCrypto(key), cfg);
    await restarted.poll();
    expect(github.findBuildRun).toHaveBeenCalledWith(cfg.workflow, response.body.imageTag, expect.any(Date));
    expect(github.dispatchBuild).toHaveBeenCalledTimes(1);
    run = { ...run, status: "completed", conclusion: "failure" };
    await restarted.poll();
    const { body } = await request(app).get(`${target.url}/deployments/status`).auth(target.token, { type: "bearer" }).expect(200);
    expect(body.atual).toMatchObject({ status: "FAILED", motivoDaFalha: LANGUAGE_FAILURE });
  });

  it("retorna 404 a outro usuário no disparo e na consulta", async () => {
    const target = await project();
    const other = await user("bob");
    await request(app).post(`${target.url}/deploy`).auth(other.token, { type: "bearer" }).expect(404);
    await request(app).get(`${target.url}/deployments/status`).auth(other.token, { type: "bearer" }).expect(404);
  });
});
