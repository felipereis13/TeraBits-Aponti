import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const runId = randomUUID().replaceAll("-", "");
const name = `terabits-api-test-${runId}`;
const db = `terabits_test_${runId}`;
const user = "terabits_test";
const password = randomBytes(32).toString("hex");
const dockerEnv = { ...process.env, POSTGRES_DB: db, POSTGRES_USER: user, POSTGRES_PASSWORD: password };
let started = false;

function docker(args, options = {}) {
  return execFileSync("docker", args, { encoding: "utf8", cwd: root, ...options }).trim();
}

function runNode(file, args, env) {
  execFileSync(process.execPath, [file, ...args], { cwd: root, env, stdio: "inherit" });
}

async function waitForPostgres() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      docker(["exec", name, "pg_isready", "-h", "127.0.0.1", "-U", user, "-d", db], { stdio: "pipe" });
      return;
    } catch {
      await setTimeout(1000);
    }
  }
  throw new Error("O PostgreSQL isolado não ficou pronto dentro de 60 segundos.");
}

function validateTestUrl(value) {
  const url = URL.parse(value);
  if (
    !url ||
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.search ||
    url.hash ||
    !/^\/terabits_test_[a-f0-9]{32}$/.test(url.pathname)
  ) {
    throw new Error("TERABITS_TEST_DATABASE_URL deve apontar para um PostgreSQL de teste no loopback.");
  }
  return url.href;
}

try {
  let testUrl = process.env.TERABITS_TEST_DATABASE_URL;
  if (testUrl === undefined) {
    docker([
      "run", "--rm", "--detach", "--name", name, "--publish", "127.0.0.1::5432",
      "--env", "POSTGRES_DB", "--env", "POSTGRES_USER", "--env", "POSTGRES_PASSWORD", "postgres:17",
    ], { env: dockerEnv });
    started = true;
    await waitForPostgres();

    const address = docker(["port", name, "5432/tcp"]);
    const port = /^127\.0\.0\.1:(\d+)$/.exec(address)?.[1];
    if (!port) throw new Error("O Docker não publicou o PostgreSQL de teste no loopback.");
    testUrl = `postgresql://${user}:${password}@127.0.0.1:${port}/${db}`;
  }

  const url = validateTestUrl(testUrl);
  const env = {
    ...process.env,
    DATABASE_URL: url,
    TERABITS_TEST_DATABASE_URL: url,
    JWT_SECRET: randomBytes(32).toString("hex"),
    ENV_VAR_MASTER_KEY: randomBytes(32).toString("base64"),
  };
  runNode("node_modules/prisma/build/index.js", ["generate"], env);
  runNode("node_modules/prisma/build/index.js", ["migrate", "deploy"], env);
  const vitestArgs = ["run", "--no-file-parallelism"];
  if (process.argv.includes("--vps")) vitestArgs.push("--config", "vitest.vps.config.ts");
  runNode("node_modules/vitest/vitest.mjs", vitestArgs, env);
} catch (error) {
  if (error instanceof Error && !("status" in error)) {
    console.error(error.message);
  }
  console.error("O comando de teste não foi concluído. Confira o PostgreSQL de teste e a saída do Prisma ou Vitest.");
  process.exitCode = 1;
} finally {
  if (started) {
    try {
      docker(["stop", name]);
    } catch {
      console.error("Não foi possível encerrar o contêiner de teste.");
      process.exitCode = 1;
    }
  }
}
