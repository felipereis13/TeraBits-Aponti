import { DomainError } from "../../errors/domain.error.js";
import type { UpsertEnvVarDto } from "./dto/env-var.dto.js";
import type { EnvVarCrypto } from "./env-var-crypto.js";
import type { EnvVarsRepository } from "./env-vars.repository.js";

export class EnvVarsService {
  constructor(
    private readonly repository: EnvVarsRepository,
    private readonly crypto?: EnvVarCrypto,
  ) {}

  async list(userId: string, projectId: string) {
    const project = await this.repository.list(userId, projectId);
    if (!project) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    return project.envVars;
  }

  async find(userId: string, projectId: string, id: string) {
    const envVar = await this.repository.find(userId, projectId, id);
    if (!envVar) throw new DomainError("NOT_FOUND", "Variável não encontrada.");
    return envVar;
  }

  async upsert(userId: string, projectId: string, { key, value }: UpsertEnvVarDto) {
    const project = await this.repository.ownProject(userId, projectId);
    if (!project) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    if (!this.crypto) {
      throw new DomainError("ENV_VAR_ENCRYPTION_UNAVAILABLE", "A chave mestra das variáveis não está configurada.");
    }
    const envVar = await this.repository.upsert(userId, project.id, key, this.crypto.encrypt(project.id, key, value));
    if (!envVar) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    return envVar;
  }

  async delete(userId: string, projectId: string, id: string) {
    if (!(await this.repository.delete(userId, projectId, id))) {
      throw new DomainError("NOT_FOUND", "Variável não encontrada.");
    }
  }
}
