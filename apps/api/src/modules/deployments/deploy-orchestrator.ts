import { GithubRequestError, type BuildWorkflowConfig, type GithubClient } from "../../adapters/github-client.js";
import type { EnvVarCrypto } from "../env-vars/env-var-crypto.js";
import type { DeploymentJob, DeploymentsRepository } from "./deployments.repository.js";

export const LANGUAGE_FAILURE = "LINGUAGEM_NAO_DETECTADA: escolha o tipo manualmente ou informe a pasta raiz";
export const DEPLOY_POLL_MS = 5_000;
export const DISPATCH_DISCOVERY_MS = 120_000;
export const DEFAULT_BUILD_TIMEOUT_MS = 25 * 60_000;
export const DEFAULT_DEPLOY_TIMEOUT_MS = 5 * 60_000;

export type WorkflowClient = Pick<GithubClient, "dispatchBuild" | "findBuildRun" | "buildRun" | "hasLanguageFailure"> & Partial<Pick<GithubClient, "buildLog">>;
export type ContainerDeployment = {
  projectId: string; deploymentId: string; buildId?: string; image: string; internalPort: number; externalPort: number;
};
export type DeploymentVps = {
  activate(target: ContainerDeployment, environment: string, deadline: number, advance?: () => Promise<void>): Promise<void>;
  recover(target: ContainerDeployment, deadline: number): Promise<void>;
  logs?(projectId: string): Promise<string>;
  remove(projectId: string): Promise<void>;
};
export type DeployConfig = {
  workflow: BuildWorkflowConfig; namespace: string; buildTimeoutMs: number; deployTimeoutMs: number;
};

export function sanitizeLog(raw: string) {
  return raw.replaceAll(String.fromCharCode(27), "")
    .replace(/-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/g, "[oculto]")
    .replace(/^.*(?:authorization|password|secret|token|senha|api[_-]?key|private[_-]?key|[a-z_][a-z_0-9]*=|:\/\/[^/ ]+@).*$/gim, "[oculto]")
    .replace(/(?:gh[pousr]_|github_pat_|ghs_|eyJ)[\w.-]+/g, "[oculto]")
    .replace(/[a-zA-Z0-9_+/=-]{32,}/g, "[oculto]")
    .trim().split(/\r?\n/).slice(-50).join("\n").slice(-8000);
}

export class DeployOrchestrator {
  private readonly interrupted = new Set<string>();
  private timer?: NodeJS.Timeout;
  private tick?: Promise<void>;
  private stopped = false;

  constructor(
    private readonly repository: DeploymentsRepository,
    private readonly github: WorkflowClient,
    private readonly vps: DeploymentVps,
    private readonly crypto: EnvVarCrypto,
    private readonly config: DeployConfig,
  ) {}

  async start() {
    for (const row of await this.repository.active()) {
      if (row.status === "DEPLOYING") this.interrupted.add(row.id);
    }
    this.schedule(0);
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.tick;
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.tick = this.poll().catch(() => console.error("Não foi possível avançar o worker de deploy."))
        .finally(() => this.schedule(DEPLOY_POLL_MS));
    }, delay);
  }

  async poll() {
    const active = await this.repository.active();
    for (const row of active) {
      if (this.stopped) return;
      try {
        await this.repository.withWorkerLock(row.id, this.config.deployTimeoutMs + 45_000, async () => {
          const job = await this.repository.job(row.id);
          if (!job) return;
          if (job.status === "QUEUED") await this.dispatch(job);
          if (job.status === "BUILDING") await this.watchBuild(job);
          if (job.status === "DEPLOYING") await this.deploy(job);
          this.interrupted.delete(row.id);
        });
      } catch {
        console.error("Não foi possível avançar um deployment.");
      }
    }
  }

  private fail(id: string, message: string) {
    return this.repository.finish(id, "FAILED", message);
  }

  private async dispatch(job: DeploymentJob) {
    await this.repository.advance(job.id, 1);
    if (job.imageTag !== `deploy-${job.id}` || job.tipo !== "DEPLOY") return this.fail(job.id, "Build inválido.");
    const installationId = job.project.user.githubConnection?.installationId;
    if (installationId === undefined) return this.fail(job.id, "Conecte o GitHub para fazer deploy.");
    if (Date.now() - job.startedAt.getTime() >= this.config.buildTimeoutMs) {
      return this.fail(job.id, "O prazo para iniciar o build expirou.");
    }
    if (!await this.repository.claimDispatch(job.id, new Date())) return;
    const [owner, repo] = job.project.repositorio.split("/");
    try {
      const runId = await this.github.dispatchBuild(this.config.workflow, {
        owner, repo, ref: job.commitSha ?? job.project.branch, tipo: job.project.tipo, installationId: String(installationId),
        imagem: `project-${job.projectId}`, tag: job.imageTag, pastaDeSaida: job.project.pastaDeSaida ?? "",
        comandoDeInicio: job.project.comandoDeInicio ?? "", pastaRaiz: job.project.pastaRaiz ?? "",
      });
      if (runId !== null) await this.repository.runFound(job.id, runId);
    } catch (error) {
      if (error instanceof GithubRequestError && [401, 403, 404, 422].includes(error.status ?? 0)) {
        await this.fail(job.id, "O GitHub recusou o disparo. Confira as permissões do App e a configuração do workflow.");
      }
      // An ambiguous dispatch is reconciled by its unique run name.
    }
  }

  private async watchBuild(job: DeploymentJob) {
    const since = job.dispatchStartedAt ?? job.startedAt;
    const elapsed = Date.now() - since.getTime();
    if (elapsed >= this.config.buildTimeoutMs) return this.fail(job.id, "O build excedeu o prazo configurado.");
    if (job.runId === null) {
      const found = await this.github.findBuildRun(this.config.workflow, job.imageTag!, since).catch(() => null);
      if (found !== null) return this.repository.runFound(job.id, found);
      if (elapsed >= DISPATCH_DISCOVERY_MS) {
        await this.fail(job.id, "O GitHub não confirmou o run. Inicie um novo deploy para tentar novamente.");
      }
      return;
    }
    const run = await this.github.buildRun(this.config.workflow, job.runId).catch(() => null);
    if (run?.status !== "completed") return;
    if (run.display_title !== `Build ${job.imageTag}`) return this.fail(job.id, "O run do GitHub não corresponde ao deployment.");
    if (run.conclusion === "success") return this.repository.deploy(job.id, new Date());
    const log = await this.github.buildLog?.(this.config.workflow, job.runId).catch(() => "");
    const languageFailure = log ? log.includes("LINGUAGEM_NAO_DETECTADA:") :
      await this.github.hasLanguageFailure(this.config.workflow, job.runId).catch(() => false);
    await this.repository.finish(job.id, "FAILED", languageFailure ? LANGUAGE_FAILURE : "O build falhou. Confira a execução no GitHub Actions.", log ? sanitizeLog(log) : null);
  }

  private async deploy(job: DeploymentJob) {
    const build = job.tipo === "ROLLBACK" ? job.rollbackTarget : job;
    let ordem = job.tipo === "ROLLBACK" ? 1 : 2;
    await this.repository.advance(job.id, ordem);
    if (!build || build.tipo !== "DEPLOY" || build.imageTag !== `deploy-${build.id}` ||
        (job.tipo === "ROLLBACK" && !build.ficouOnlineEm)) return this.fail(job.id, "Imagem inválida.");
    const target: ContainerDeployment = {
      buildId: build.id,
      projectId: job.projectId, deploymentId: job.id,
      image: `ghcr.io/${this.config.namespace}/project-${job.projectId}:${build.imageTag}`,
      internalPort: job.project.portaInterna, externalPort: job.project.portaExterna,
    };
    const deadline = (job.deployStartedAt ?? job.startedAt).getTime() + this.config.deployTimeoutMs;
    const interrupted = this.interrupted.has(job.id);
    try {
      if (interrupted || Date.now() >= deadline) {
        await this.vps.recover(target, Date.now() + 20_000);
        return this.fail(job.id, interrupted ? "interrompido" : "O deploy excedeu o prazo configurado.");
      }
      const variables = await this.repository.encryptedEnvironment(job.projectId);
      const environment = variables.map(({ key, ...encrypted }) => {
        const value = this.crypto.decrypt(job.projectId, key, encrypted);
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || /[\r\n\0]/.test(value) || ["PORT", "SERVER_PORT"].includes(key)) {
          throw new Error("Variável incompatível com o arquivo de deploy.");
        }
        return `${key}=${value}`;
      });
      environment.push(`PORT=${target.internalPort}`, `SERVER_PORT=${target.internalPort}`, "");
      await this.vps.activate(target, environment.join("\n"), deadline, () => this.repository.advance(job.id, ++ordem));
      await this.repository.finish(job.id, "ONLINE", null);
    } catch (error) {
      await this.vps.recover(target, Date.now() + 20_000).catch(() => {
        console.error("A VPS não confirmou a recuperação do deployment.");
      });
      const reason = interrupted ? "interrompido" : "Falha ao preparar ou ativar a imagem na VPS.";
      const diagnostic = error instanceof Error && /^(?:O cont|A porta|Imagem baixada|Porta tempor|O comando remoto)/.test(error.message)
        ? sanitizeLog(error.message) : reason;
      await this.repository.finish(job.id, "FAILED", reason, diagnostic);
    }
  }
}
