import { StringDecoder } from "node:string_decoder";
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import ssh2, { type Client, type SFTPWrapper } from "ssh2";
import type { ContainerDeployment, DeploymentVps } from "../modules/deployments/deploy-orchestrator.js";
import { probeHttp } from "./http-probe.js";

export const CONTAINER_MEMORY_LIMIT = "512m";
const HEALTH_TIMEOUT_MS = 75_000;
const OUTPUT_LIMIT = 16_384;
const LOG_LIMIT = 2 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const namespace = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type SshConfig = {
  host: string; port: number; user: string; privateKey: Buffer; fingerprint: string;
  ghcrUsername: string; ghcrReadToken: string;
};

export type RegistryAccess = {
  login(session: Pick<RemoteSession, "run">, credentials: string): Promise<void>;
  pull(session: Pick<RemoteSession, "run">, credentials: string, image: string): Promise<void>;
};

function containerNames(projectId: string) {
  if (!uuid.test(projectId)) throw new Error("Identificador remoto inválido.");
  const current = `terabits-${projectId}`;
  return { current, candidate: `${current}-candidate`, backup: `${current}-backup` };
}

function validateTarget(target: ContainerDeployment) {
  const registry = target.image.split("/")[1] ?? "";
  const validPort = (port: number) => Number.isInteger(port) && port >= 1 && port <= 65535;
  const buildId = target.buildId ?? target.deploymentId;
  if (!uuid.test(buildId) || !uuid.test(target.deploymentId) || !namespace.test(registry) || registry.length > 39 ||
      target.image !== `ghcr.io/${registry}/project-${target.projectId}:deploy-${buildId}` ||
      !validPort(target.internalPort) || !validPort(target.externalPort)) throw new Error("Destino remoto inválido.");
  return containerNames(target.projectId);
}

function shellArgument(value: string) {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

class RemoteSession {
  constructor(private readonly client: Client, private readonly deadline: number) {}

  exec(args: string[], stdin?: string, limit = OUTPUT_LIMIT) {
    const seconds = Math.ceil((this.deadline - Date.now()) / 1000);
    if (seconds <= 0) return Promise.reject(new Error("O prazo do comando SSH expirou."));
    const base = ["timeout", `${seconds}s`, ...args].map(shellArgument).join(" ");
    const command = args[0] === "docker" && args[1] === "logs" ? base + " 2>&1" : base;
    return new Promise<{ code: number; output: string }>((resolve, reject) => {
      this.client.exec(command, (error, stream) => {
        if (error) return reject(new Error("Não foi possível executar o comando SSH."));
        let output = "";
        const decoder = new StringDecoder("utf8");
        const capture = (data: Buffer) => { output = (output + decoder.write(data)).slice(-limit); };
        stream.on("data", capture);
        stream.stderr.on("data", capture);
        stream.once("error", () => reject(new Error("O canal SSH foi interrompido.")));
        stream.once("close", (code?: number) => resolve({ code: code ?? -1, output: output + decoder.end() }));
        stream.end(stdin);
      });
    });
  }

  async run(args: string[], stdin?: string) {
    const { code, output } = await this.exec(args, stdin);
    if (code !== 0) throw new Error("O comando remoto falhou.");
    return output.trim();
  }

  async projectDirectory(projectId: string) {
    const home = await this.run(["pwd", "-P"]);
    if (!/^\/(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(home)) {
      throw new Error("Diretório SSH inválido.");
    }
    return posix.join(home, ".terabits", "projects", projectId);
  }

  async writeEnv(file: string, environment: string) {
    const sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
      this.client.sftp((error, connection) => error ? reject(new Error("Falha ao abrir SFTP.")) : resolve(connection));
    });
    const content = Buffer.from(environment);
    try {
      await new Promise<void>((resolve, reject) => {
        sftp.writeFile(file, content, { flag: "wx", mode: 0o600 }, (error) => {
          if (error) reject(new Error("Falha ao enviar o arquivo pelo SFTP."));
          else resolve();
        });
      });
      await new Promise<void>((resolve, reject) => {
        sftp.chmod(file, 0o600, (error) => error ? reject(new Error("Falha ao restringir as permissões do arquivo.")) : resolve());
      });
    } finally {
      content.fill(0);
      sftp.end();
    }
  }

  async inspect(name: string) {
    const template = '{{.State.Running}} {{index .Config.Labels "io.terabits.deployment-id"}}';
    const result = await this.exec(["docker", "container", "inspect", "--format", template, name]);
    if (result.code === 0) {
      const [running, deployment] = result.output.trim().split(/\s+/);
      return { running: running === "true", deployment };
    }
    if (/No such (?:container|object)/i.test(result.output)) return null;
    throw new Error("Não foi possível consultar o contêiner na VPS.");
  }

  async removeContainer(name: string) {
    if (await this.inspect(name)) await this.run(["docker", "rm", "-f", name]);
  }

  async restore(current: string, backup: string) {
    const active = await this.inspect(current);
    if (active) {
      if (!active.running) await this.run(["docker", "start", current]);
      return;
    }
    const saved = await this.inspect(backup);
    if (!saved) return;
    await this.run(["docker", "rename", backup, current]);
    if (!saved.running) await this.run(["docker", "start", current]);
  }

  async waitHealthy(name: string, port: number, deadline: number) {
    const until = Math.min(deadline, Date.now() + HEALTH_TIMEOUT_MS);
    while (Date.now() < until) {
      if (!(await this.inspect(name))?.running) throw new Error("O contêiner parou antes de responder.");
      const remaining = until - Date.now();
      if (remaining <= 0) break;
      if (await probeHttp((callback) => this.client.forwardOut("127.0.0.1", 0, "127.0.0.1", port, callback),
        port, Math.min(2_000, remaining))) return;
      await sleep(500);
    }
    throw new Error("O contêiner não respondeu HTTP dentro do prazo.");
  }

  async startContainer(name: string, target: ContainerDeployment, envFile: string, imageId: string, port: string, candidate = false) {
    await this.run([
      "docker", "run", "-d", "--pull=never", "--name", name,
      "--restart", candidate ? "no" : "unless-stopped", "--memory", CONTAINER_MEMORY_LIMIT,
      "--label", `io.terabits.project-id=${target.projectId}`, "--label", `io.terabits.deployment-id=${target.deploymentId}`,
      "--env-file", envFile, "-p", port, imageId,
    ]);
  }
}

export class SshClient implements DeploymentVps {
  private readonly registry: RegistryAccess;

  constructor(private readonly config: SshConfig, registry?: RegistryAccess) {
    this.registry = registry ?? {
      login: async (session, credentials) => {
        await session.run(["docker", "--config", credentials, "login", "ghcr.io", "--username", config.ghcrUsername, "--password-stdin"],
          `${config.ghcrReadToken}\n`);
      },
      pull: async (session, credentials, image) => { await session.run(["docker", "--config", credentials, "pull", image]); },
    };
  }

  private async remote<T>(deadline: number, work: (session: RemoteSession) => Promise<T>): Promise<T> {
    const client = new ssh2.Client();
    let timer: NodeJS.Timeout | undefined;
    try {
      const connection = new Promise<void>((resolve, reject) => {
        client.once("ready", resolve);
        client.on("error", () => reject(new Error("Não foi possível acessar a VPS por SSH.")));
        client.once("close", () => reject(new Error("A conexão SSH foi encerrada.")));
        client.connect({
          host: this.config.host, port: this.config.port, username: this.config.user,
          privateKey: this.config.privateKey, readyTimeout: 8_000,
          hostVerifier: (hostKey: Buffer) => {
            const hash = createHash("sha256").update(hostKey).digest("base64").replace(/=+$/, "");
            return `SHA256:${hash}` === this.config.fingerprint;
          },
        });
      });
      const expired = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("O prazo da operação SSH expirou.")), Math.max(0, deadline - Date.now()));
      });
      return await Promise.race([expired, connection.then(() => work(new RemoteSession(client, deadline)))]);
    } finally {
      clearTimeout(timer);
      client.destroy();
    }
  }

  async logs(projectId: string) {
    const { current } = containerNames(projectId);
    return this.remote(Date.now() + 12_000, async (session) => {
      if (!await session.inspect(current)) return "";
      const result = await session.exec(["docker", "logs", "--tail", "200", "--timestamps", current], undefined, LOG_LIMIT);
      if (result.code !== 0) {
        if (/No such container/i.test(result.output)) return "";
        throw new Error("Logs indisponíveis.");
      }
      return result.output;
    });
  }

  async activate(target: ContainerDeployment, environment: string, deadline: number, advance?: () => Promise<void>) {
    const names = validateTarget(target);
    await this.remote(deadline, async (session) => {
      const directory = posix.join(await session.projectDirectory(target.projectId), target.deploymentId);
      const envFile = posix.join(directory, ".env");
      const credentials = posix.join(directory, "docker");
      await session.run(["mkdir", "-p", "-m", "700", directory]);
      await session.run(["chmod", "700", directory]);
      await session.run(["mkdir", "-p", "-m", "700", credentials]);
      try {
        await this.registry.login(session, credentials);
        await session.run(["rm", "-f", "--", envFile]);
        await session.writeEnv(envFile, environment);
        await this.registry.pull(session, credentials, target.image);
        await session.run(["rm", "-rf", "--", credentials]);
        const imageId = await session.run(["docker", "image", "inspect", "--format", "{{.Id}}", target.image]);
        if (!/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error("Imagem baixada inválida.");

        await advance?.();
        await session.removeContainer(names.candidate);
        await session.startContainer(names.candidate, target, envFile, imageId, `127.0.0.1::${target.internalPort}`, true);
        await advance?.();
        const address = await session.run(["docker", "port", names.candidate, `${target.internalPort}/tcp`]);
        const port = /^127\.0\.0\.1:([0-9]{1,5})$/.exec(address)?.[1];
        if (!port) throw new Error("Porta temporária inválida.");
        await session.waitHealthy(names.candidate, Number(port), deadline);
        await session.removeContainer(names.candidate);

        // Keep the previous instance until the replacement has passed its probe.
        await session.restore(names.current, names.backup);
        if (await session.inspect(names.current)) {
          await session.removeContainer(names.backup);
          await session.run(["docker", "rename", names.current, names.backup]);
          await session.run(["docker", "stop", "--time", "10", names.backup]);
        }
        await session.startContainer(names.current, target, envFile, imageId, `${target.externalPort}:${target.internalPort}`);
        await session.waitHealthy(names.current, target.externalPort, deadline);
        if (target.buildId && target.buildId !== target.deploymentId && await session.inspect(names.backup)) {
          // Repeating a rollback can leave a stopped copy of the same image.
          const previous = await session.run(["docker", "inspect", "--format", "{{.Image}}", names.backup]);
          if (previous === imageId) await session.removeContainer(names.backup);
        }
      } finally {
        await session.run(["rm", "-rf", "--", directory]);
      }
    });
  }

  async recover(target: ContainerDeployment, deadline: number) {
    const names = validateTarget(target);
    await this.remote(deadline, async (session) => {
      await session.removeContainer(names.candidate);
      const current = await session.inspect(names.current);
      if (current?.deployment === target.deploymentId) await session.removeContainer(names.current);
      await session.restore(names.current, names.backup);
      const directory = posix.join(await session.projectDirectory(target.projectId), target.deploymentId);
      await session.run(["rm", "-rf", "--", directory]);
    });
  }

  async remove(projectId: string) {
    const names = containerNames(projectId);
    await this.remote(Date.now() + 25_000, async (session) => {
      const directory = await session.projectDirectory(projectId);
      await session.removeContainer(names.candidate);
      await session.run(["rm", "-rf", "--", directory]);
      await session.removeContainer(names.backup);
      await session.removeContainer(names.current);
    });
  }
}
