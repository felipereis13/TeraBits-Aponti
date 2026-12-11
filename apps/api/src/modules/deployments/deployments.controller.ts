import type { Request } from "express";
import { DomainError } from "../../errors/domain.error.js";
import { toDeploymentResponse, toDeploymentStatusResponse } from "./deployments.mapper.js";
import type { DeploymentsService } from "./deployments.service.js";
import { deploymentParamsSchema } from "./dto/deployment.dto.js";

function projectId(req: Request) {
  const parsed = deploymentParamsSchema.safeParse(req.params);
  if (!parsed.success) throw new DomainError("INVALID_INPUT", "Identificador de projeto inválido.");
  return parsed.data.projectId;
}

export function deploymentsController(service: DeploymentsService) {
  return {
    enqueue: async (req: Request, res: import("express").Response) => {
      res.status(202).json(toDeploymentResponse(await service.enqueue(res.locals.userId, projectId(req))));
    },
    status: async (req: Request, res: import("express").Response) => {
      res.json(toDeploymentStatusResponse(await service.status(res.locals.userId, projectId(req))));
    },
  };
}
