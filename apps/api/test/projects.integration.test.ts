import { generateKeyPairSync } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GithubClient } from "../src/adapters/github-client.js";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database.js";
import { EnvVarCrypto, parseEnvVarMasterKey } from "../src/modules/env-vars/env-var-crypto.js";
import { projectTypes, TIPOS_TESTADOS } from "../src/modules/projects/project-types.js";

const secret = new TextEncoder().encode(process.env.JWT_SECRET);
const key = parseEnvVarMasterKey(process.env.ENV_VAR_MASTER_KEY ?? "");
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const github = new GithubClient({
  appId: "321",
  slug: "terabits-test",
  clientId: "ClientIdForTests",
  clientSecret: "client-secret-test-only",
  callbackUrl: "http://127.0.0.1:5173/github/callback",
  privateKey,
}, async (input, init) => {
  const url = new URL(input.toString());
  const token = new Headers(init?.headers).get("Authorization");
  const installation = /^\/app\/installations\/(101|202)\/access_tokens$/.exec(url.pathname);
  if (installation) return Response.json({ token: installation[1] }, { status: 201 });
  const owner = token === "Bearer 101" ? "alice" : "bob";
  if (url.pathname === "/installation/repositories") {
    return Response.json({ repositories: [
      { full_name: owner + "/app", private: true, default_branch: "main" },
      { full_name: owner + "/outro", private: false, default_branch: "next" },
    ] });
  }
  if (url.pathname === "/repos/" + owner + "/app/branches") {
    return Response.json([{ name: "main" }, { name: "feature/app" }]);
  }
  if (url.pathname === "/repos/" + owner + "/outro/branches") return Response.json([{ name: "next" }]);
  return Response.json({}, { status: 404 });
});
const basicProject = { nome: "Meu projeto", repositorio: "alice/app", branch: "main", portaInterna: 3000 };
const projectFields = [
  "branch", "comandoDeInicio", "id", "nome", "pastaDeSaida", "pastaRaiz",
  "portaExterna", "portaInterna", "repositorio", "tipo",
];
const variableFields = ["id", "key", "value"];
let db: ReturnType<typeof createDatabase>;
let app: Awaited<ReturnType<typeof createApp>>;

beforeAll(async () => {
  const testUrl = process.env.TERABITS_TEST_DATABASE_URL;
  if (!testUrl || !/^\/terabits_test_[a-f0-9]{32}$/.test(new URL(testUrl).pathname)) {
    throw new Error("Execute npm test para criar o PostgreSQL isolado.");
  }
  db = createDatabase(testUrl);
  app = await createApp(db, secret, github, key);
});

beforeEach(async () => {
  await db.$transaction([db.user.deleteMany(), db.loginRateLimit.deleteMany()]);
});

afterAll(async () => {
  await db?.$disconnect();
});

async function login(accountLogin = "alice") {
  const credentials = { email: accountLogin + "@example.com", password: "Senha-de-teste-projetos-123" };
  const registered = await request(app).post("/auth/register").send(credentials).expect(201);
  const userId: string = registered.body.id;
  await db.githubConnection.create({
    data: { userId, accountLogin, installationId: accountLogin === "alice" ? 101n : 202n },
    select: { userId: true },
  });
  const loggedIn = await request(app).post("/auth/login").send(credentials).expect(200);
  return { userId, token: loggedIn.body.token as string };
}

function create(token: string, fields: object = {}) {
  return request(app).post("/projects").auth(token, { type: "bearer" }).send({ ...basicProject, ...fields });
}

function putVariable(token: string, path: string, key = "API_KEY", value = "valor de teste") {
  return request(app).put(path + "/env-vars").auth(token, { type: "bearer" }).send({ key, value });
}

describe("Projetos", () => {
  it("retorna o catálogo de tipos com campos exatos e testados primeiro", async () => {
    const response = await request(app).get("/project-types").expect(200);
    for (const item of response.body) expect(Object.keys(item).sort()).toEqual(["testado", "tipo"]);
    expect(response.body.map((item: { tipo: string }) => item.tipo)).toEqual(projectTypes);
    expect(response.body.filter((item: { testado: boolean }) => item.testado)
      .map((item: { tipo: string }) => item.tipo)).toEqual(TIPOS_TESTADOS);
    expect(response.body.slice(0, TIPOS_TESTADOS.length).every((item: { testado: boolean }) => item.testado)).toBe(true);
  });

  it("usa NODE quando o tipo é omitido e devolve os campos exatos na criação, consulta e atualização", async () => {
    const { token } = await login();
    const created = await create(token).expect(201);
    expect(created.body).toEqual({
      ...basicProject, tipo: "NODE", id: expect.any(String), portaExterna: 4000,
      pastaDeSaida: null, comandoDeInicio: null, pastaRaiz: null,
    });
    const path = "/projects/" + created.body.id;
    const found = await request(app).get(path).auth(token, { type: "bearer" }).expect(200);
    const listed = await request(app).get("/projects").auth(token, { type: "bearer" }).expect(200);
    const saved = await request(app).patch(path).auth(token, { type: "bearer" }).send({ branch: "feature/app" }).expect(200);
    expect(saved.body.branch).toBe("feature/app");
    expect(listed.body).toEqual([created.body]);
    for (const item of [created.body, found.body, listed.body[0], saved.body]) {
      expect(Object.keys(item).sort()).toEqual(projectFields);
    }
  });

  it("aloca portas distintas na criação simultânea e reutiliza a menor porta liberada", async () => {
    const { token } = await login();
    const responses = await Promise.all([create(token).expect(201), create(token).expect(201)]);
    expect(responses.map(({ body }) => body.portaExterna).sort()).toEqual([4000, 4001]);
    const removed = responses.find(({ body }) => body.portaExterna === 4000)!;
    await request(app).delete("/projects/" + removed.body.id).auth(token, { type: "bearer" }).expect(204);
    const replacement = await create(token).expect(201);
    expect(replacement.body.portaExterna).toBe(removed.body.portaExterna);
  });

  it("retorna 409 quando todas as portas externas estão ocupadas", async () => {
    const { userId, token } = await login();
    await db.project.createMany({
      data: Array.from({ length: 100 }, (_, offset) => ({ ...basicProject, userId, portaExterna: 4000 + offset })),
    });
    const refused = await create(token).expect(409);
    expect(refused.body.error.code).toBe("PROJECT_PORTS_EXHAUSTED");
  });

  it("limita a 10 projetos sob criação simultânea e permite que outro usuário crie", async () => {
    const alice = await login();
    const bob = await login("bob");
    for (let index = 0; index < 9; index++) await create(alice.token).expect(201);

    const results = await Promise.all([create(alice.token), create(alice.token)]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(results.find(({ status }) => status === 409)?.body.error.code).toBe("PROJECT_LIMIT_REACHED");
    expect(await db.project.count({ where: { userId: alice.userId } })).toBe(10);

    await create(bob.token, { repositorio: "bob/app" }).expect(201);
    expect(await db.project.count({ where: { userId: bob.userId } })).toBe(1);
  });

  it("recusa tipo, porta, repositório ou branch inválidos e valida mudanças de repositório e branch", async () => {
    const { token } = await login();
    for (const fields of [{ tipo: "UNKNOWN" }, { portaInterna: 0 }, { portaInterna: 65536 },
      { portaInterna: 80.5 }, { portaExterna: 4000 }, { repositorio: "https://github.com/alice/app" },
      { branch: "inexistente" }]) {
      await create(token, fields).expect(400);
    }
    await create(token, { repositorio: "bob/app" }).expect(404);
    expect(await db.project.count()).toBe(0);
    const created = await create(token).expect(201);
    const path = "/projects/" + created.body.id;
    await request(app).patch(path).auth(token, { type: "bearer" }).send({ repositorio: "alice/outro" }).expect(400);
    const saved = await request(app).patch(path).auth(token, { type: "bearer" })
      .send({ repositorio: "alice/outro", branch: "next" }).expect(200);
    expect(saved.body).toMatchObject({ repositorio: "alice/outro", branch: "next" });
  });

  it("aplica dist para STATIC e limpa campos incompatíveis ao mudar o tipo", async () => {
    const { token } = await login();
    const created = await create(token, { comandoDeInicio: "npm start", pastaRaiz: "apps/web" }).expect(201);
    const path = "/projects/" + created.body.id;
    const staticProject = await request(app).patch(path).auth(token, { type: "bearer" }).send({ tipo: "STATIC" }).expect(200);
    expect(staticProject.body).toMatchObject({ pastaDeSaida: "dist", comandoDeInicio: null, pastaRaiz: "apps/web" });
    const backToNode = await request(app).patch(path).auth(token, { type: "bearer" }).send({ tipo: "NODE" }).expect(200);
    expect(backToNode.body.pastaDeSaida).toBeNull();
    const withoutOutput = await create(token, { tipo: "STATIC" }).expect(201);
    expect(withoutOutput.body.pastaDeSaida).toBe("dist");
  });

  it("aceita PORT só como sufixo de argumento após = ou : e recusa sintaxe perigosa", async () => {
    const { token } = await login();
    for (const comandoDeInicio of ["node server.js --port=$PORT", "server --bind 0.0.0.0:$PORT"]) {
      const created = await create(token, { comandoDeInicio }).expect(201);
      expect(created.body.comandoDeInicio).toBe(comandoDeInicio);
    }
    for (const comandoDeInicio of [
      "node --port=${PORT}", "node --port=$OTHER", "node $PORT", "node --port=$PORT2",
      "node --port=$PORT --bind 0.0.0.0:$PORT", "node --port=$PORT/path",
      "node ;other", "node |other", "node &other", "node >out", "node <in", "node `other`",
      "node 'server.js'", 'node "server.js"', "node\nserver.js", "node server.js\n", "/bin/node",
      "node /etc/passwd", "node --source=/etc/passwd", "node ../server.js", "node a/../server.js",
      "node C:\\server.js", "node C:/server.js",
    ]) {
      await create(token, { comandoDeInicio }).expect(400);
    }
    for (const path of ["/dist", "../dist", "apps/../dist", "out;cmd", "dist\n"]) {
      await create(token, { tipo: "STATIC", pastaDeSaida: path }).expect(400);
      await create(token, { pastaRaiz: path }).expect(400);
    }
    expect(await db.project.count()).toBe(2);
  });

  it("impede A de listar, ler, alterar ou excluir projetos e variáveis de B", async () => {
    const { token: alice } = await login();
    const { token: bob } = await login("bob");
    const project = await create(bob, { repositorio: "bob/app" }).expect(201);
    const path = "/projects/" + project.body.id;
    const variable = await putVariable(bob, path).expect(200);
    const variablePath = path + "/env-vars/" + variable.body.id;
    const projects = await request(app).get("/projects").auth(alice, { type: "bearer" }).expect(200);
    expect(projects.body).toEqual([]);
    await request(app).get(path).auth(alice, { type: "bearer" }).expect(404);
    await request(app).patch(path).auth(alice, { type: "bearer" }).send({ nome: "Alterado" }).expect(404);
    await request(app).delete(path).auth(alice, { type: "bearer" }).expect(404);
    await request(app).get(path + "/env-vars").auth(alice, { type: "bearer" }).expect(404);
    await putVariable(alice, path, "API_KEY", "outro valor").expect(404);
    await request(app).get(variablePath).auth(alice, { type: "bearer" }).expect(404);
    await request(app).delete(variablePath).auth(alice, { type: "bearer" }).expect(404);
    const ownerProject = await request(app).get(path).auth(bob, { type: "bearer" }).expect(200);
    expect(ownerProject.body).toEqual(project.body);
    const ownerVariable = await request(app).get(variablePath).auth(bob, { type: "bearer" }).expect(200);
    expect(ownerVariable.body).toEqual(variable.body);
    const stored = await db.envVar.findUniqueOrThrow({ where: { id: variable.body.id } });
    expect(new EnvVarCrypto(key).decrypt(project.body.id, stored.key, stored)).toBe("valor de teste");
  });
});

describe("Variáveis de projeto", () => {
  it("armazena somente a cifra, renova o IV e mascara o valor em todos os DTOs", async () => {
    const { token } = await login();
    const project = await create(token).expect(201);
    const projectId: string = project.body.id;
    const path = "/projects/" + projectId;
    const plaintext = "  segredo-inicial com acentuação  ";
    const created = await putVariable(token, path, "API_KEY", plaintext).expect(200);
    const original = await db.envVar.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(Object.keys(original).sort()).toEqual(["authTag", "id", "iv", "key", "projectId", "valueEncrypted"]);
    expect(Buffer.from(original.valueEncrypted).includes(Buffer.from(plaintext))).toBe(false);
    expect(new EnvVarCrypto(key).decrypt(projectId, "API_KEY", original)).toBe(plaintext);

    const updated = await putVariable(token, "/projects/" + projectId.toUpperCase(), "API_KEY", "segredo novo").expect(200);
    const latest = await db.envVar.findUniqueOrThrow({ where: { id: updated.body.id } });
    expect(latest.iv).not.toEqual(original.iv);
    expect(new EnvVarCrypto(key).decrypt(projectId, "API_KEY", latest)).toBe("segredo novo");
    expect(updated.body).toEqual(created.body);
    const variablePath = path + "/env-vars/" + created.body.id;
    const found = await request(app).get(variablePath).auth(token, { type: "bearer" }).expect(200);
    const list = await request(app).get(path + "/env-vars").auth(token, { type: "bearer" }).expect(200);
    for (const variable of [created.body, updated.body, found.body, list.body[0]]) {
      expect(Object.keys(variable).sort()).toEqual(variableFields);
      expect(variable).toMatchObject({ key: "API_KEY", value: "••••••" });
    }
    await request(app).delete(variablePath).auth(token, { type: "bearer" }).expect(204);
    expect(await db.envVar.count()).toBe(0);
  });

  it("recusa chaves inválidas ou reservadas e valores longos ou com quebras de linha", async () => {
    const { token } = await login();
    const project = await create(token).expect(201);
    const path = "/projects/" + project.body.id;
    for (const reserved of ["PORT", "SERVER_PORT"]) {
      const response = await putVariable(token, path, reserved).expect(400);
      expect(response.body.error.message).toContain("injetadas pelo Terabits");
    }
    for (const invalidKey of ["1KEY", "KEY-NAME", "KEY\n", "A".repeat(129)]) {
      await putVariable(token, path, invalidKey).expect(400);
    }
    for (const invalidValue of ["v\n", "v\r", "v\u2028", "é".repeat(1025)]) {
      await putVariable(token, path, "API_KEY", invalidValue).expect(400);
    }
    expect(await db.envVar.count()).toBe(0);
    await putVariable(token, path, "_".repeat(128), "é".repeat(1024)).expect(200);
  });

  it("resolve dois PUT simultâneos da mesma chave em uma única linha, sem erro", async () => {
    const { token } = await login();
    const project = await create(token).expect(201);
    const projectId: string = project.body.id;
    const path = "/projects/" + projectId;
    const [first, second] = await Promise.all([
      putVariable(token, path, "API_KEY", "primeiro").expect(200),
      putVariable(token, path, "API_KEY", "segundo").expect(200),
    ]);
    expect(first.body).toEqual(second.body);
    expect(await db.envVar.count({ where: { projectId, key: "API_KEY" } })).toBe(1);
    const stored = await db.envVar.findUniqueOrThrow({ where: { id: first.body.id } });
    expect(["primeiro", "segundo"]).toContain(new EnvVarCrypto(key).decrypt(projectId, "API_KEY", stored));
  });
});
