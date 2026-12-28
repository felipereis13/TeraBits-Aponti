import type { DeploymentRecord, DeploymentsRepository } from "./deployments.repository.js";
import type { DeploymentDetailResponseDto, DeploymentResponseDto, DeploymentStatusResponseDto, LogsResponseDto } from "./dto/deployment.dto.js";

type Detail = NonNullable<Awaited<ReturnType<DeploymentsRepository["detail"]>>>;

export function toDetail(row: Detail): DeploymentDetailResponseDto {
  return {
    ...toDeploymentResponse(row),
    etapas: row.steps.map((step) => ({
      ordem: step.ordem, nome: step.nome, status: step.status, startedAt: step.startedAt?.toISOString() ?? null,
      finishedAt: step.finishedAt?.toISOString() ?? null, mensagemDeErro: step.mensagemDeErro, trechoDoLog: step.trechoDoLog,
    })),
  };
}

export function toLogs(lines: { instante: string; texto: string }[]): LogsResponseDto {
  return { linhas: lines.map(({ instante, texto }) => ({ instante, texto })) };
}

export function toDeploymentResponse(row: DeploymentRecord): DeploymentResponseDto {
  const imageTag = row.tipo === "ROLLBACK" ? row.rollbackTarget?.imageTag : row.imageTag;
  if (imageTag == null) throw new Error("Deployment sem origem de imagem.");
  return {
    id: row.id, tipo: row.tipo, status: row.status, imageTag,
    gatilho: row.gatilho, commitSha: row.commitSha, ficouOnlineEm: row.ficouOnlineEm?.toISOString() ?? null,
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
