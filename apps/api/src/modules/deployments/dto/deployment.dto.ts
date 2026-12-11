import { z } from "zod";

export const deploymentParamsSchema = z.object({ projectId: z.uuid().toLowerCase() });
export type DeploymentParamsDto = z.infer<typeof deploymentParamsSchema>;

export type DeploymentResponseDto = {
  id: string;
  tipo: "DEPLOY" | "ROLLBACK";
  status: "QUEUED" | "BUILDING" | "DEPLOYING" | "ONLINE" | "FAILED";
  imageTag: string;
  motivoDaFalha: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type DeploymentStatusResponseDto = { atual: DeploymentResponseDto | null; online: DeploymentResponseDto | null };
