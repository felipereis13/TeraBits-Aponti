import { createHash, generateKeyPairSync } from "node:crypto";
import { jwtVerify } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GithubClient } from "../src/adapters/github-client.js";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database.js";

const callbackUrl = "http://127.0.0.1:5173/github/callback";
const appId = "321";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const githubFetch = vi.fn<typeof fetch>();
const github = new GithubClient({
  appId,
  slug: "terabits-test",
  clientId: "ClientIdForTests",
  clientSecret: "client-secret-test-only",
  callbackUrl,
  privateKey,
}, githubFetch);
const secret = new TextEncoder().encode(process.env.JWT_SECRET);
let db: ReturnType<typeof createDatabase>;
let app: Awaited<ReturnType<typeof createApp>>;

const installationsA = [{ id: 101, account: { login: "alice" } }];
const installationsB = [{ id: 202, account: { login: "bob" } }];
const reposA = [
  { full_name: "alice/publico", private: false, default_branch: "main", ignored: true },
  { full_name: "alice/privado", private: true, default_branch: "develop", ignored: true },
];
const reposB = [{ full_name: "bob/privado", private: true, default_branch: "main", ignored: true }];

beforeAll(async () => {
  const testUrl = process.env.TERABITS_TEST_DATABASE_URL;
  if (!testUrl || !/^\/terabits_test_[a-f0-9]{32}$/.test(new URL(testUrl).pathname)) {
    throw new Error("Execute npm test para criar o PostgreSQL isolado.");
  }
  db = createDatabase(testUrl);
  app = await createApp(db, secret, github);
});

beforeEach(async () => {
  await db.$transaction([db.user.deleteMany(), db.loginRateLimit.deleteMany()]);
  githubFetch.mockReset();
  githubFetch.mockImplementation(async (input, init) => {
    const url = new URL(input.toString());
    const authorization = new Headers(init?.headers).get("Authorization");
    if (url.href === "https://github.com/login/oauth/access_token") {
      const form = new URLSearchParams(String(init?.body));
      return Response.json({ access_token: `user-token-${form.get("code")}` });
    }
    if (url.origin !== "https://api.github.com") throw new Error("Destino inesperado.");

    if (url.pathname === "/user/installations") {
      const installations = authorization === "Bearer user-token-bob" ? installationsB : installationsA;
      return Response.json({
        installations: authorization === "Bearer user-token-multiple"
          ? [...installationsA, ...installationsB]
          : installations,
      });
    }
    const tokenMatch = /^\/app\/installations\/(101|202)\/access_tokens$/.exec(url.pathname);
    if (tokenMatch) {
      await jwtVerify(authorization?.replace(/^Bearer /, "") ?? "", publicKey, {
        issuer: appId,
        algorithms: ["RS256"],
      });
      expect(JSON.parse(String(init?.body))).toEqual({ permissions: { contents: "read", metadata: "read" } });
      return Response.json({ token: `installation-token-${tokenMatch[1]}` }, { status: 201 });
    }
    if (url.pathname === "/installation/repositories") {
      if (authorization === "Bearer installation-token-202") return Response.json({ repositories: reposB });
      expect(authorization).toBe("Bearer installation-token-101");
      if (url.searchParams.get("page") === "1") {
        return Response.json({ repositories: [reposA[0]] }, {
          headers: { Link: '<https://api.github.com/installation/repositories?page=2>; rel="next"' },
        });
      }
      return Response.json({ repositories: [reposA[1]] });
    }
    if (url.pathname === "/repos/alice/privado/branches") {
      expect(authorization).toBe("Bearer installation-token-101");
      return Response.json([{ name: "develop", commit: { sha: "internal" } }, { name: "feature/a" }]);
    }
    throw new Error("Chamada ao GitHub inesperada.");
  });
});

afterAll(async () => {
  await db?.$disconnect();
});

async function login(name: string) {
  const credentials = { email: `${name}@example.com`, password: "Senha-de-teste-github-123" };
  const register = await request(app).post("/auth/register").send(credentials).expect(201);
  const response = await request(app).post("/auth/login").send(credentials).expect(200);
  return { id: register.body.id as string, token: response.body.token as string };
}

async function authorize(token: string) {
  const response = await request(app).post("/github/authorize").auth(token, { type: "bearer" }).expect(200);
  expect(Object.keys(response.body)).toEqual(["url"]);
  const url = new URL(response.body.url);
  expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
  expect(url.searchParams.get("redirect_uri")).toBe(callbackUrl);
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  const state = url.searchParams.get("state")!;
  const challenge = url.searchParams.get("code_challenge")!;
  expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return { state, challenge };
}

function callback(token: string, state: string, code = "alice", installationId?: number) {
  const payload = { state, code, installation_id: installationId };
  return request(app).post("/github/callback").auth(token, { type: "bearer" }).send(payload);
}

describe("Conexão com GitHub", () => {
  it("quando o callback não traz a sessão do Terabits, então exige autenticação", async () => {
    const { token } = await login("alice");
    const { state } = await authorize(token);
    const response = await request(app).post("/github/callback").send({ code: "alice", state }).expect(401);
    expect(Object.keys(response.body)).toEqual(["error"]);
    expect(Object.keys(response.body.error).sort()).toEqual(["code", "message"]);
    expect(githubFetch).not.toHaveBeenCalled();
    expect(await db.githubConnection.count()).toBe(0);
  });

  it("quando o usuário autoriza a instalação, então vincula e lista repositórios públicos, privados e branches com os campos exatos", async () => {
    const { token } = await login("alice");
    const install = await request(app).post("/github/install").auth(token, { type: "bearer" }).expect(200);
    expect(Object.keys(install.body)).toEqual(["url"]);
    expect(install.body.url).toBe("https://github.com/apps/terabits-test/installations/new");
    const statusBefore = await request(app).get("/github/connection").auth(token, { type: "bearer" }).expect(200);
    expect(statusBefore.body).toEqual({ accountLogin: null, conectado: false });

    const { state, challenge } = await authorize(token);
    const linked = await callback(token, state, "alice", 101).expect(200);
    expect(linked.body).toEqual({ accountLogin: "alice", conectado: true });
    expect(Object.keys(linked.body).sort()).toEqual(["accountLogin", "conectado"]);
    const exchange = new URLSearchParams(String(githubFetch.mock.calls[0][1]?.body));
    expect(createHash("sha256").update(exchange.get("code_verifier")!).digest("base64url")).toBe(challenge);
    expect(await db.githubState.count()).toBe(0);
    const statusAfter = await request(app).get("/github/connection").auth(token, { type: "bearer" }).expect(200);
    expect(Object.keys(statusAfter.body).sort()).toEqual(["accountLogin", "conectado"]);

    const repositories = await request(app).get("/github/repositories").auth(token, { type: "bearer" }).expect(200);
    expect(repositories.body).toEqual([
      { fullName: "alice/publico", private: false, defaultBranch: "main" },
      { fullName: "alice/privado", private: true, defaultBranch: "develop" },
    ]);
    for (const repo of repositories.body) expect(Object.keys(repo).sort()).toEqual(["defaultBranch", "fullName", "private"]);
    const branches = await request(app).get("/github/repositories/alice/privado/branches").auth(token, { type: "bearer" }).expect(200);
    expect(branches.body).toEqual([{ name: "develop" }, { name: "feature/a" }]);
    for (const branch of branches.body) expect(Object.keys(branch)).toEqual(["name"]);
  });

  it("quando A tenta vincular a instalação de B ou consultar suas branches, então não recebe seus dados", async () => {
    const alice = await login("alice");
    const bob = await login("bob");
    await callback(bob.token, (await authorize(bob.token)).state, "bob", 202).expect(200);
    const rejected = await callback(alice.token, (await authorize(alice.token)).state, "alice", 202).expect(403);
    expect(rejected.body.error.code).toBe("GITHUB_INSTALLATION_FORBIDDEN");
    await request(app).get("/github/repositories").auth(alice.token, { type: "bearer" }).expect(409);
    await callback(alice.token, (await authorize(alice.token)).state).expect(200);
    const repos = await request(app).get("/github/repositories").auth(alice.token, { type: "bearer" }).expect(200);
    expect(repos.body.map((repo: { fullName: string }) => repo.fullName)).toEqual(["alice/publico", "alice/privado"]);
    await request(app).get("/github/repositories/bob/privado/branches").auth(alice.token, { type: "bearer" }).expect(404);
    expect(githubFetch.mock.calls.some(([url]) => url.toString().includes("/repos/bob/privado/branches"))).toBe(false);
    expect(githubFetch.mock.calls.some(([url]) => url.toString().includes("/app/installations/202/access_tokens"))).toBe(false);
  });

  it("quando o state é inválido, expirado ou pertence a outro usuário, então recusa antes de chamar o GitHub", async () => {
    const alice = await login("alice");
    const bob = await login("bob");
    const { state } = await authorize(alice.token);
    for (const [token, wrongState] of [[alice.token, "x".repeat(43)], [bob.token, state]]) {
      const rejected = await callback(token, wrongState).expect(400);
      expect(rejected.body.error.code).toBe("GITHUB_INVALID_STATE");
    }
    await db.githubState.update({ where: { userId: alice.id }, data: { expiresAt: new Date(0) } });
    const expired = await callback(alice.token, state).expect(400);
    expect(expired.body.error.code).toBe("GITHUB_INVALID_STATE");
    expect(githubFetch).not.toHaveBeenCalled();
    expect(await db.githubConnection.count()).toBe(0);
  });

  it("quando dois callbacks usam o mesmo state, então somente um consegue consumi-lo", async () => {
    const { token } = await login("alice");
    const { state } = await authorize(token);
    const responses = await Promise.all([callback(token, state), callback(token, state)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
    expect(await db.githubConnection.count()).toBe(1);
    expect(githubFetch).toHaveBeenCalledTimes(2);
    await callback(token, state).expect(400);
  });

  it("quando o retorno não indica a instalação e há mais de uma autorizada, então pede reconexão", async () => {
    const { token } = await login("alice");
    const { state } = await authorize(token);
    const response = await callback(token, state, "multiple").expect(409);
    expect(response.body.error).toMatchObject({
      code: "GITHUB_AMBIGUOUS_INSTALLATION",
      message: expect.stringContaining("Reconecte"),
    });
    expect(await db.githubConnection.count()).toBe(0);
  });

  it("quando o GitHub falha, então oculta tokens, código e segredos de respostas e logs", async () => {
    const { token } = await login("alice");
    const { state } = await authorize(token);
    const markers = ["user-token-private", "installation-token-private", "client-secret-test-only", "callback-code-private"];
    githubFetch
      .mockResolvedValueOnce(Response.json({ access_token: markers[0] }))
      .mockResolvedValueOnce(Response.json({ message: markers.join(" ") }, { status: 500 }));
    const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "info"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    try {
      const response = await callback(token, state, markers[3]).expect(502);
      expect(response.body.error.code).toBe("GITHUB_UPSTREAM_ERROR");
      const output = response.text + JSON.stringify(logs.flatMap((log) => log.mock.calls));
      for (const marker of markers) expect(output).not.toContain(marker);
      expect(await db.githubConnection.count()).toBe(0);
    } finally {
      for (const log of logs) log.mockRestore();
    }
  });
});
