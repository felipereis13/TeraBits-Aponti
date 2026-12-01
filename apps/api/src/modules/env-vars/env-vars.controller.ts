import type { Request, RequestHandler } from "express";
import { DomainError } from "../../errors/domain.error.js";
import { projectParamsSchema } from "../projects/dto/project.dto.js";
import { envVarParamsSchema, upsertEnvVarSchema } from "./dto/env-var.dto.js";
import { toEnvVarResponse } from "./env-vars.mapper.js";
import type { EnvVarsService } from "./env-vars.service.js";

function projectId(req: Request) {
  const result = projectParamsSchema.safeParse(req.params);
  if (!result.success) throw new DomainError("INVALID_INPUT", "Identificador de projeto inválido.");
  return result.data.projectId;
}

function envVarParams(req: Request) {
  const result = envVarParamsSchema.safeParse(req.params);
  if (!result.success) throw new DomainError("INVALID_INPUT", "Identificador de projeto ou variável inválido.");
  return result.data;
}

export function envVarsController(envVars: EnvVarsService) {
  const list: RequestHandler = async (req, res) => {
    res.json((await envVars.list(res.locals.userId, projectId(req))).map(toEnvVarResponse));
  };

  const find: RequestHandler = async (req, res) => {
    const { projectId, envVarId } = envVarParams(req);
    res.json(toEnvVarResponse(await envVars.find(res.locals.userId, projectId, envVarId)));
  };

  const upsert: RequestHandler = async (req, res) => {
    const result = upsertEnvVarSchema.safeParse(req.body);
    if (!result.success) throw new DomainError("INVALID_INPUT", result.error.issues[0].message);
    res.json(toEnvVarResponse(await envVars.upsert(res.locals.userId, projectId(req), result.data)));
  };

  const remove: RequestHandler = async (req, res) => {
    const { projectId, envVarId } = envVarParams(req);
    await envVars.delete(res.locals.userId, projectId, envVarId);
    res.status(204).end();
  };

  return { list, find, upsert, remove };
}
