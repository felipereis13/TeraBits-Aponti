import { DomainError } from "../../errors/domain.error.js";
import type { DeploymentVps } from "../deployments/deploy-orchestrator.js";
import type { GithubService } from "../github/github.service.js";
import type { CreateProjectDto, UpdateProjectDto } from "./dto/project.dto.js";
import type { ProjectType } from "./project-types.js";
import type { ProjectsRepository } from "./projects.repository.js";

type Settings = {
  tipo: ProjectType;
  pastaDeSaida?: string | null;
  comandoDeInicio?: string | null;
};

function projectSettings(input: Settings, previous?: Settings) {
  if (input.tipo === "STATIC") {
    if (input.comandoDeInicio != null) {
      throw new DomainError("INVALID_INPUT", "Comando de início não se aplica a projetos estáticos.");
    }
    const pastaDeSaida = input.pastaDeSaida === undefined ? previous?.pastaDeSaida : input.pastaDeSaida;
    return { pastaDeSaida: pastaDeSaida ?? "dist", comandoDeInicio: null };
  }

  if (input.pastaDeSaida != null) {
    throw new DomainError("INVALID_INPUT", "Pasta de saída só é aceita para projetos estáticos.");
  }
  const comandoDeInicio = input.comandoDeInicio === undefined ? previous?.comandoDeInicio : input.comandoDeInicio;
  return { pastaDeSaida: null, comandoDeInicio: comandoDeInicio ?? null };
}

export class ProjectsService {
  constructor(
    private readonly repository: ProjectsRepository,
    private readonly github: GithubService,
    private readonly vps?: Pick<DeploymentVps, "remove">,
  ) {}

  list(userId: string) {
    return this.repository.list(userId);
  }

  async find(userId: string, id: string) {
    const project = await this.repository.find(userId, id);
    if (!project) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    return project;
  }

  async create(userId: string, input: CreateProjectDto) {
    const settings = projectSettings(input);
    await this.verifyBranch(userId, input.repositorio, input.branch);
    const result = await this.repository.create(userId, { ...input, ...settings, pastaRaiz: input.pastaRaiz ?? null });
    if (result.status === "ports_exhausted") {
      throw new DomainError("PROJECT_PORTS_EXHAUSTED", "Todas as portas externas estão ocupadas.");
    }
    if (result.status === "user_limit") {
      throw new DomainError("PROJECT_LIMIT_REACHED", "Cada usuário pode cadastrar até 10 projetos.");
    }
    return result.project;
  }

  async update(userId: string, id: string, input: UpdateProjectDto) {
    const current = await this.find(userId, id);
    const { repositorio = current.repositorio, branch = current.branch, tipo = current.tipo } = input;
    const settings = projectSettings({ ...input, tipo }, current);
    if (repositorio !== current.repositorio || branch !== current.branch) {
      await this.verifyBranch(userId, repositorio, branch);
    }

    const result = await this.repository.update(userId, current, { ...input, ...settings, repositorio, branch, tipo });
    if (result.status === "missing") throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    if (result.status === "active") throw new DomainError("DEPLOYMENT_ACTIVE", "Aguarde o deployment ativo antes de editar o projeto.");
    if (result.status === "changed") throw new DomainError("PROJECT_CHANGED", "O projeto mudou durante a edição. Recarregue e tente novamente.");
    return result.project;
  }

  async delete(userId: string, id: string) {
    const vps = this.vps;
    const cleanup = vps && (async () => {
      try {
        await vps.remove(id);
      } catch {
        throw new DomainError("PROJECT_SSH_CLEANUP_FAILED", "A limpeza na VPS não foi confirmada. O projeto e a porta continuam reservados.");
      }
    });
    const result = await this.repository.delete(userId, id, cleanup);
    if (result === "missing") throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    if (result === "active") throw new DomainError("DEPLOYMENT_ACTIVE", "Aguarde o deployment ativo antes de excluir o projeto.");
    if (result === "ssh_unavailable") throw new DomainError("PROJECT_SSH_CLEANUP_FAILED", "Configure o acesso à VPS antes de excluir o projeto.");
  }

  private async verifyBranch(userId: string, repositorio: string, branch: string) {
    const [owner, repo] = repositorio.split("/");
    const branches = await this.github.branches(userId, { owner, repo });
    if (!branches.some(({ name }) => name === branch)) {
      throw new DomainError("INVALID_INPUT", "A branch não está disponível no repositório selecionado.");
    }
  }
}
