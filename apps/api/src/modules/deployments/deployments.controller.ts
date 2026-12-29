import type { Request, Response } from "express";
import { DomainError } from "../../errors/domain.error.js";
import { toDetail, toLogs, toDeploymentResponse, toDeploymentStatusResponse } from "./deployments.mapper.js";
import type { DeploymentsService } from "./deployments.service.js";
import { rollbackSchema, deploymentParamsSchema } from "./dto/deployment.dto.js";

function projectId(req: Request) {
  const parsed = deploymentParamsSchema.safeParse(req.params);
  if (!parsed.success) throw new DomainError("INVALID_INPUT", "Identificador de projeto inválido.");
  return parsed.data.projectId;
}

export function deploymentsController(service: DeploymentsService) {
  return {
    history: async (req: Request, res: Response) => {
      res.json((await service.history(res.locals.userId, projectId(req))).map(toDeploymentResponse));
    },
    detail: async (req: Request, res: Response) => {
      const parsed = rollbackSchema.safeParse({ deploymentId: req.params.deploymentId });
      if (!parsed.success) throw new DomainError("INVALID_INPUT", "Deploy inválido.");
      res.json(toDetail(await service.detail(res.locals.userId, projectId(req), parsed.data.deploymentId)));
    },
    rollback: async (req: Request, res: Response) => {
      const parsed = rollbackSchema.safeParse(req.body);
      if (!parsed.success) throw new DomainError("INVALID_INPUT", "Deploy inválido.");
      res.status(202).json(toDeploymentResponse(await service.rollback(res.locals.userId, projectId(req), parsed.data.deploymentId)));
    },
    logs: async (req: Request, res: Response) => {
      res.json(toLogs(await service.logs(res.locals.userId, projectId(req))));
    },
    enqueue: async (req: Request, res: Response) => {
      res.status(202).json(toDeploymentResponse(await service.enqueue(res.locals.userId, projectId(req))));
    },
    status: async (req: Request, res: Response) => {
      res.json(toDeploymentStatusResponse(await service.status(res.locals.userId, projectId(req))));
    },
  };
}
