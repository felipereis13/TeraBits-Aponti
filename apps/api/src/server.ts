import { createApp } from "./app.js";
import { createDatabase } from "./database.js";
import { applicationConfig } from "./env.js";

try {
  const config = applicationConfig();
  const db = createDatabase(config.databaseUrl);
  const github = config.github ? new GithubClient(config.github) : undefined;
  const app = await createApp(db, config.secret, github, config.envVarMasterKey);
  const server = app.listen(config.port, "127.0.0.1", () => {
    console.info(`API Terabits em http://127.0.0.1:${config.port}`);
  });

  server.on("error", () => {
    console.error("Não foi possível abrir a porta da API Terabits.");
    process.exitCode = 1;
    void db.$disconnect();
  });

  function shutdown() {
    server.close(() => void db.$disconnect());
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} catch {
  console.error("Não foi possível iniciar a API Terabits. Confira a configuração local.");
  process.exitCode = 1;
}
import { GithubClient } from "./adapters/github-client.js";
