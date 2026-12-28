import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuildInputs, WorkflowRun } from "../src/adapters/github-client.js";
import { GithubClient } from "../src/adapters/github-client.js";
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
const fields = ["commitSha", "ficouOnlineEm", "finishedAt", "gatilho", "id", "imageTag", "motivoDaFalha", "startedAt", "status", "tipo"];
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
const logs = vi.fn(async () => "");
const vps: DeploymentVps = { logs, activate: unexpectedVpsCall, recover: unexpectedVpsCall, remove: unexpectedVpsCall };

beforeAll(async () => {
  if (!tests || !/^\/terabits_test_[a-f0-9]{32}$/.test(new URL(tests).pathname)) {
    throw new Error("Execute npm test para criar o PostgreSQL isolado.");
  }
  db = createDatabase(tests);
  app = await createApp(db, secret, undefined, key, vps);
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
      data: { projectId: target.id, tipo: "ROLLBACK", rollbackTargetId: first.body.id },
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

  it("resolve o build original, aceita repeticao e impede conflito e alvo invalido", async () => {
    const target = await project();
    const auth = { type: "bearer" } as const;
    const rollback = (deploymentId: string) => request(app).post(`${target.url}/rollbacks`)
      .auth(target.token, auth).send({ deploymentId });
    const { body: build } = await request(app).post(`${target.url}/deploy`).auth(target.token, auth).expect(202);
    expect(build.gatilho).toBe("PRIMEIRO_DEPLOY");
    await rollback(build.id).expect(409);
    const repository = new DeploymentsRepository(db);
    await repository.finish(build.id, "FAILED", "teste");
    await rollback(build.id).expect(400);
    const { body: next } = await request(app).post(`${target.url}/deploy`).auth(target.token, auth).expect(202);
    expect(next.gatilho).toBe("DEPLOY_MANUAL");
    await repository.finish(next.id, "ONLINE", null);
    const { body: first } = await rollback(next.id).expect(202);
    await repository.finish(first.id, "ONLINE", null);
    const { body: second } = await rollback(first.id).expect(202);
    expect(second).toMatchObject({ imageTag: next.imageTag, gatilho: "ROLLBACK" });
    expect(await db.deployment.findUnique({ where: { id: second.id }, select: { rollbackTargetId: true, imageTag: true } }))
      .toEqual({ rollbackTargetId: next.id, imageTag: null });
    await repository.finish(second.id, "ONLINE", null);
    const history = await request(app).get(`${target.url}/deployments`).auth(target.token, auth).expect(200);
    expect(history.body[0].imageTag).toBe(next.imageTag);
    expect(Object.keys(history.body[0]).sort()).toEqual(fields);
    const detail = await request(app).get(`${target.url}/deployments/${second.id}`).auth(target.token, auth).expect(200);
    expect(Object.keys(detail.body).sort()).toEqual(["etapas", ...fields].sort());
    expect(detail.body.imageTag).toBe(next.imageTag);
    expect(detail.body.etapas).toHaveLength(3);
    await db.deployment.updateMany({ where: { id: next.id }, data: { imageTag: "deploy-invalid;pwd" } });
    await rollback(next.id).expect(400);
    await request(app).post(`${target.url}/rollbacks`).auth(target.token, auth).send({ deploymentId: next.id, imageTag: "x" }).expect(400);
    const otherProject = await db.project.create({ data: {
      userId: (await db.project.findUniqueOrThrow({ where: { id: target.id }, select: { userId: true } })).userId,
      nome: "outro", repositorio: "alice/other", branch: "main", portaInterna: 3000, portaExterna: 4092,
    }, select: { id: true } });
    await request(app).post(`/projects/${otherProject.id}/rollbacks`).auth(target.token, auth).send({ deploymentId: first.id }).expect(404);
  });

  it("isola o historico, etapas, logs e rollback e oculta dados da conexao", async () => {
    const target = await project();
    const other = await user("bob");
    const auth = { type: "bearer" } as const;
    const { body } = await request(app).post(`${target.url}/deploy`).auth(target.token, auth);
    for (const path of ["deployments", `deployments/${body.id}`, "logs"]) {
      await request(app).get(`${target.url}/${path}`).auth(other.token, auth).expect(404);
    }
    await request(app).post(`${target.url}/rollbacks`).auth(other.token, auth).send({ deploymentId: body.id }).expect(404);
    const read = () => request(app).get(`${target.url}/logs`).auth(target.token, auth);
    const instante = "2026-12-28T12:00:00.123456789Z";
    logs.mockResolvedValueOnce(`${instante} stdout
${instante} erro stderr
`);
    expect((await read().expect(200)).body).toEqual({ linhas: [{ instante, texto: "stdout" }, { instante, texto: "erro stderr" }] });
    logs.mockResolvedValueOnce(Array.from({ length: 204 }, (_, i) => `${instante} linha ${i}`).join("\n"));
    const tail = await read().expect(200);
    expect(tail.body.linhas).toHaveLength(200);
    expect(tail.body.linhas[0].texto).toBe("linha 4");
    logs.mockRejectedValueOnce(Error("ssh://admin:senha@host /private/key"));
    const failure = await read();
    expect(failure.status).toBe(502);
    expect(failure.text).not.toMatch(/admin|senha|host|private|key/i);
  });

  it("mantem as etapas anteriores e encerra as seguintes ao falhar", async () => {
    const target = await project();
    const auth = { type: "bearer" } as const;
    const { body } = await request(app).post(`${target.url}/deploy`).auth(target.token, auth);
    const repo = new DeploymentsRepository(db);
    await repo.advance(body.id, 1);
    await repo.advance(body.id, 2);
    await repo.finish(body.id, "FAILED", "imagem ausente");
    const detail = await request(app).get(`${target.url}/deployments/${body.id}`).auth(target.token, auth).expect(200);
    expect(detail.body.etapas.map((step: { status: string }) => step.status)).toEqual(["SUCESSO", "FALHA", "NAO_EXECUTADA", "NAO_EXECUTADA"]);
    expect(detail.body.etapas[1].mensagemDeErro).toBe("imagem ausente");
  });

  it("fixa o commit do cartao no build e limita e sanitiza o log de falha", async () => {
    const target = await project();
    const sha = "1".repeat(40);
    const client = Object.create(GithubClient.prototype) as GithubClient;
    client.resolveCommit = vi.fn(async () => sha);
    const api = await createApp(db, secret, client, key, vps);
    const auth = { type: "bearer" } as const;
    const { body } = await request(api).post(`${target.url}/deploy`).auth(target.token, auth).expect(202);
    expect(body).toMatchObject({ commitSha: sha, gatilho: "PRIMEIRO_DEPLOY" });
    expect(client.resolveCommit).toHaveBeenCalledWith(101n, "alice/app", "main");
    github.buildLog = vi.fn(async () => [
      "linha antiga", ...Array.from({ length: 52 }, () => "falha ".repeat(40)),
      "Authorization: Bearer segredo", "TOKEN=privado", "ghp_valor", "ultima linha",
    ].join("\n"));
    await orchestrator.poll();
    expect(dispatched?.ref).toBe(sha);
    expect(github.buildLog).not.toHaveBeenCalled();
    run = { ...run, status: "completed", conclusion: "failure" };
    await orchestrator.poll();
    const detail = await request(api).get(`${target.url}/deployments/${body.id}`).auth(target.token, auth).expect(200);
    const text = detail.body.etapas[0].trechoDoLog;
    expect(text).toContain("ultima linha");
    expect(text).not.toMatch(/antiga|segredo|privado|ghp_valor/);
    expect(text.length).toBeLessThanOrEqual(8000);
    expect(text.split("\n").length).toBeLessThanOrEqual(50);
  });
});
