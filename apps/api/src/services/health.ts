import { ApiError } from "../errors.js";
import type { HealthRepository } from "../repositories/health.js";

export class HealthService {
  constructor(private readonly health: HealthRepository) {}

  async check() {
    try {
      await this.health.ping();
    } catch {
      throw new ApiError(503, "DATABASE_UNAVAILABLE", "Banco de dados indisponível.");
    }
  }
}
