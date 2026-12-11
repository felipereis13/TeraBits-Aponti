import { DomainError } from "../../errors/domain.error.js";
import type { DeploymentsRepository } from "./deployments.repository.js";

export class DeploymentsService {
  constructor(private readonly repository: DeploymentsRepository) {}

  async enqueue(userId: string, projectId: string) {
    const result = await this.repository.enqueue(userId, projectId);
    if (!result) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    return result;
  }

  async status(userId: string, projectId: string) {
    const result = await this.repository.status(userId, projectId);
    if (!result) throw new DomainError("NOT_FOUND", "Projeto não encontrado.");
    return result;
  }
}
