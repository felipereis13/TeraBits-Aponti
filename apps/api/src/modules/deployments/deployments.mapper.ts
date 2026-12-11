import type { DeploymentRecord } from "./deployments.repository.js";
import type { DeploymentResponseDto, DeploymentStatusResponseDto } from "./dto/deployment.dto.js";

export function toDeploymentResponse(row: DeploymentRecord): DeploymentResponseDto {
  return {
    id: row.id, tipo: row.tipo, status: row.status, imageTag: row.imageTag,
    motivoDaFalha: row.motivoDaFalha, startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

export function toDeploymentStatusResponse(status: { atual: DeploymentRecord | null; online: DeploymentRecord | null }): DeploymentStatusResponseDto {
  return {
    atual: status.atual ? toDeploymentResponse(status.atual) : null,
    online: status.online ? toDeploymentResponse(status.online) : null,
  };
}
