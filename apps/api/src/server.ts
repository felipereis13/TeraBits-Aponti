import { createApp } from "./app.js";
import { GithubClient } from "./adapters/github-client.js";
import { SshClient } from "./adapters/ssh-client.js";
import { createDatabase } from "./database.js";
import { applicationConfig, StartupConfigError } from "./env.js";
import { DeployOrchestrator } from "./modules/deployments/deploy-orchestrator.js";
import { DeploymentsRepository } from "./modules/deployments/deployments.repository.js";
import { EnvVarCrypto } from "./modules/env-vars/env-var-crypto.js";

try {
  const config = applicationConfig();
  const db = createDatabase(config.databaseUrl);
  const github = new GithubClient(config.github);
  const vps = new SshClient(config.ssh);
  const worker = new DeployOrchestrator(new DeploymentsRepository(db), github, vps, new EnvVarCrypto(config.envVarMasterKey), config.deploy);
  const app = await createApp(db, config.secret, github, config.envVarMasterKey, vps);
  const server = app.listen(config.port, "127.0.0.1", () => {
    console.info(`API Terabits em http://127.0.0.1:${config.port}`);
    void worker.start().catch(() => {
      console.error("Não foi possível iniciar o worker de deploy. Confira a conexão e as migrations do PostgreSQL.");
      process.exitCode = 1;
      shutdown();
    });
  });

  server.on("error", () => {
    console.error("Não foi possível abrir a porta da API Terabits.");
    process.exitCode = 1;
    void worker.stop().finally(() => db.$disconnect());
  });

  function shutdown() {
    const stopping = worker.stop();
    server.close(() => void stopping.finally(() => db.$disconnect()));
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} catch (error) {
  console.error(error instanceof StartupConfigError ? error.message : "Não foi possível iniciar a API Terabits. Confira a configuração local.");
  process.exitCode = 1;
}
