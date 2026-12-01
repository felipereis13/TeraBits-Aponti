import { verify } from "argon2";
import type { Express } from "express";
import { decodeJwt, SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database.js";

const email = "teste@example.com";
const password = "Senha-de-teste-123";
const invalidPassword = "Senha-incorreta-123";
const secret = new TextEncoder().encode(process.env.JWT_SECRET);
let app: Express;
let db: ReturnType<typeof createDatabase>;

beforeAll(async () => {
  const testUrl = process.env.TERABITS_TEST_DATABASE_URL;
  if (!testUrl || !/^\/terabits_test_[a-f0-9]{32}$/.test(new URL(testUrl).pathname)) {
    throw new Error("Execute npm test para criar o PostgreSQL isolado.");
  }
  db = createDatabase(testUrl);
  app = await createApp(db, secret);
});

beforeEach(async () => {
  await db.$transaction([db.user.deleteMany(), db.loginRateLimit.deleteMany()]);
});

afterAll(async () => {
  await db?.$disconnect();
});

function register(address = email) {
  return request(app).post("/auth/register").send({ email: address, password });
}

describe("API base", () => {
  it("quando o PostgreSQL responde, então /health retorna 200", async () => {
    const response = await request(app).get("/health").expect(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("quando o cadastro é válido, então cria um usuário e expõe somente o perfil público", async () => {
    const response = await register().expect(201);
    expect(response.body).toEqual({ id: expect.any(String), email, createdAt: expect.any(String) });
    expect(response.text.includes(password)).toBe(false);

    const saved = await db.user.findUniqueOrThrow({ where: { email } });
    expect(saved.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(await verify(saved.passwordHash, password)).toBe(true);
  });

  it("quando o e-mail já existe, então retorna 409 mesmo com espaços ou caixa diferentes", async () => {
    await register().expect(201);
    const response = await register(`  ${email.toUpperCase()}  `).expect(409);
    expect(response.body.error.code).toBe("EMAIL_ALREADY_REGISTERED");
    expect(await db.user.count({ where: { email } })).toBe(1);
  });

  it("quando o login é válido, então emite JWT de uma hora e permite acesso a /me", async () => {
    const registered = await register().expect(201);
    const response = await request(app).post("/auth/login").send({ email, password }).expect(200);
    expect(Object.keys(response.body)).toEqual(["token"]);
    const claims = decodeJwt(response.body.token);
    expect(claims.sub).toBe(registered.body.id);
    expect(claims.exp! - claims.iat!).toBe(3600);

    const profile = await request(app).get("/me").set("Authorization", `Bearer ${response.body.token}`).expect(200);
    expect(profile.body).toEqual(registered.body);
  });

  it("quando a senha é incorreta, então retorna 401 sem senha nem hash na resposta ou nos logs", async () => {
    await register().expect(201);
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "info"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    try {
      const response = await request(app).post("/auth/login").send({ email, password: invalidPassword }).expect(401);
      const unknown = await request(app).post("/auth/login").send({ email: "outro@example.com", password: invalidPassword }).expect(401);
      expect(response.body).toEqual({ error: { code: "INVALID_CREDENTIALS", message: "Credenciais inválidas." } });
      expect(unknown.body).toEqual(response.body);
      const logs = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
      for (const output of [response.text, unknown.text, logs]) {
        expect(output.includes(invalidPassword) || output.includes(password) || output.includes("$argon2id$")).toBe(false);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("quando /me é acessado sem token, então retorna 401", async () => {
    const response = await request(app).get("/me").expect(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it("quando o token é inválido ou expirado, então /me retorna 401", async () => {
    const registered = await register().expect(201);
    const expired = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("terabits-api")
      .setSubject(registered.body.id)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
      .sign(secret);
    for (const token of ["token-invalido", expired]) {
      await request(app).get("/me").set("Authorization", `Bearer ${token}`).expect(401);
    }
  });

  it("quando os dois registros são simultâneos, então cria exatamente um usuário", async () => {
    const responses = await Promise.all([register(), register(email.toUpperCase())]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await db.user.count({ where: { email } })).toBe(1);
  });

  it("quando um IP faz seis tentativas de login na mesma janela, então uma recebe 429", async () => {
    const responses = await Promise.all(Array.from({ length: 6 }, () =>
      request(app).post("/auth/login").send({ email, password: invalidPassword }),
    ));
    expect(responses.map((response) => response.status).sort()).toEqual([401, 401, 401, 401, 401, 429]);
    expect(responses.find((response) => response.status === 429)?.headers["retry-after"]).toBe("60");
    expect(await db.loginRateLimit.count({ where: { attempts: 5 } })).toBe(1);
  });

  it("quando o corpo é inválido, então retorna 400 sem reproduzir a senha", async () => {
    const response = await register("email-inválido").expect(400);
    expect(response.body.error.code).toBe("INVALID_INPUT");
    expect(response.text.includes(password)).toBe(false);
  });

  it("quando o cadastro é válido, então /auth/register retorna 201 com exatamente id, email e createdAt", async () => {
    const response = await register().expect(201);
    expect(Object.keys(response.body).sort()).toEqual(["createdAt", "email", "id"]);
  });

  it("quando as credenciais são válidas, então /auth/login retorna 200 com exatamente token", async () => {
    await register().expect(201);
    const response = await request(app).post("/auth/login").send({ email, password }).expect(200);
    expect(Object.keys(response.body)).toEqual(["token"]);
  });

  it("quando o JWT é válido, então /me retorna 200 com exatamente id, email e createdAt", async () => {
    await register().expect(201);
    const login = await request(app).post("/auth/login").send({ email, password }).expect(200);
    const response = await request(app).get("/me").set("Authorization", `Bearer ${login.body.token}`).expect(200);
    expect(Object.keys(response.body).sort()).toEqual(["createdAt", "email", "id"]);
  });
});
