import { DomainError } from "../../errors/domain.error.js";
import type { HealthRepository } from "./health.repository.js";

export class HealthService {
  constructor(private readonly health: HealthRepository) {}

  async check() {
    try {
      await this.health.ping();
    } catch {
      throw new DomainError("DATABASE_UNAVAILABLE", "Banco de dados indisponível.");
    }
  }
}
