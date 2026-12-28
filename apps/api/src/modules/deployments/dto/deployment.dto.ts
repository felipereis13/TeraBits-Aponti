import { z } from "zod";

export const rollbackSchema = z.strictObject({ deploymentId: z.uuid().toLowerCase() });
export type RollbackDto = z.infer<typeof rollbackSchema>;
export type LogsResponseDto = { linhas: { instante: string; texto: string }[] };
export type DeploymentDetailResponseDto = DeploymentResponseDto & {
  etapas: { ordem: number; nome: string; status: string; startedAt: string | null; finishedAt: string | null;
    mensagemDeErro: string | null; trechoDoLog: string | null }[];
};

export const deploymentParamsSchema = z.object({ projectId: z.uuid().toLowerCase() });
export type DeploymentParamsDto = z.infer<typeof deploymentParamsSchema>;

export type DeploymentResponseDto = {
  id: string;
  tipo: "DEPLOY" | "ROLLBACK";
  status: "QUEUED" | "BUILDING" | "DEPLOYING" | "ONLINE" | "FAILED";
  imageTag: string;
  gatilho: "PRIMEIRO_DEPLOY" | "DEPLOY_MANUAL" | "ROLLBACK" | null;
  commitSha: string | null;
  ficouOnlineEm: string | null;
  motivoDaFalha: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type DeploymentStatusResponseDto = { atual: DeploymentResponseDto | null; online: DeploymentResponseDto | null };
