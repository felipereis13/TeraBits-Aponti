import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const port = Number(process.env.DAST_PORT || "3100");
const baseUrl = "http://127.0.0.1:" + port;
const env = {
  ...process.env,
  NODE_ENV: "test",
  PORT: String(port),
  API_PORT: String(port),
  DATABASE_URL: process.env.DATABASE_URL || process.env.TERABITS_TEST_DATABASE_URL || "postgresql://terabits_ci:terabits_ci_only@127.0.0.1:15432/terabits_test_00000000000000000000000000000000",
  JWT_SECRET: process.env.JWT_SECRET || "dast-test-secret-key-with-at-least-32-bytes-123456"
};

const child = spawn(process.execPath, ["apps/api/dist/server.js"], {
  env,
  stdio: ["ignore", "pipe", "pipe"]
});

let serverLogs = "";
child.stdout.on("data", (d) => { serverLogs += d.toString(); });
child.stderr.on("data", (d) => { serverLogs += d.toString(); });

async function waitReady() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(baseUrl + "/health");
      if (typeof res.status === "number") return;
    } catch {}
    await sleep(250);
  }
  throw new Error("API nao respondeu a tempo no DAST. Logs:\n" + serverLogs);
}

function assert(cond, msg) {
  if (!cond) throw new Error("Falha DAST: " + msg);
}

try {
  await waitReady();
  const health = await fetch(baseUrl + "/health");
  assert(!health.headers.get("x-powered-by"), "Header X-Powered-By nao deve estar exposto");

  const unauthMe = await fetch(baseUrl + "/me");
  assert(unauthMe.status === 401 || unauthMe.status === 403, "Rota /me sem token deve bloquear (401/403), obteve " + unauthMe.status);

  const badLogin = await fetch(baseUrl + "/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "naoexiste@exemplo.local", password: "invalida" })
  });
  const badBodyText = await badLogin.text();
  assert(!/at Object\.|node_modules|Error:\s/i.test(badBodyText), "Resposta de erro nao deve vazar stack trace");

  const notFound = await fetch(baseUrl + "/rota-inexistente-dast");
  assert(notFound.status === 404, "Rota inexistente deve retornar 404, obteve " + notFound.status);

  console.log("DAST OK: verificacoes dinamicas HTTP concluidas com sucesso.");
} finally {
  child.kill("SIGTERM");
}
