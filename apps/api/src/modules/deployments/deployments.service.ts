import { DomainError } from "../../errors/domain.error.js";
import type { DeploymentsRepository, DeploymentRecord } from "./deployments.repository.js";

export function parseLogs(raw: string) {
  return raw.split(/\r?\n/).flatMap((line) => {
    const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z) (.*)$/.exec(line);
    if (!match || !Number.isFinite(Date.parse(match[1]))) return [];
    return [{ instante: match[1], texto: match[2] }];
  }).slice(-200);
}

export class DeploymentsService {
  constructor(
    private readonly repository: DeploymentsRepository,
    private readonly vps?: { logs?(id: string): Promise<string> },
    private readonly github?: { resolveCommit(installation: bigint, repo: string, branch: string): Promise<string> },
  ) {}

  async rollback(userId: string, projectId: string, id: string) {
    const result = await this.repository.rollback(userId, projectId, id, (row: DeploymentRecord) => {
      const build = row.tipo === "ROLLBACK" ? row.rollbackTarget : row;
      if (!row.ficouOnlineEm || !build?.ficouOnlineEm || build.tipo !== "DEPLOY" ||
          build.imageTag !== `deploy-${build.id}`) {
        throw new DomainError("INVALID_INPUT", "Versão indisponível para rollback.");
      }
      return build.id;
    });
    if (!result) throw new DomainError("NOT_FOUND", "Versão não encontrada.");
    return result;
  }

  async history(userId: string, projectId: string) {
    if (!await this.repository.owns(userId, projectId)) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    return this.repository.history(userId, projectId);
  }

  async detail(userId: string, projectId: string, id: string) {
    const row = await this.repository.detail(userId, projectId, id);
    if (!row) throw new DomainError("NOT_FOUND", "Deploy não encontrado.");
    return row;
  }

  async logs(userId: string, projectId: string) {
    if (!await this.repository.owns(userId, projectId)) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    try {
      if (!this.vps?.logs) throw Error();
      return parseLogs(await this.vps.logs(projectId));
    } catch {
      throw new DomainError("LOGS_UNAVAILABLE", "Não foi possível consultar os logs.");
    }
  }

  async enqueue(userId: string, projectId: string) {
    const project = await this.repository.sourceForDeploy(userId, projectId);
    if (!project) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    if (project.deployments[0]) return project.deployments[0];
    const installation = project.user.githubConnection?.installationId;
    let sha: string | undefined;
    if (installation && this.github) {
      sha = await this.github.resolveCommit(installation, project.repositorio, project.branch)
        .catch(() => { throw new DomainError("GITHUB_UNAVAILABLE", "Não foi possível consultar o commit."); });
    }
    const result = await this.repository.enqueue(userId, projectId, project, sha);
    if (!result) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    return result;
  }

  async status(userId: string, projectId: string) {
    const result = await this.repository.status(userId, projectId);
    if (!result) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    return result;
  }
}
