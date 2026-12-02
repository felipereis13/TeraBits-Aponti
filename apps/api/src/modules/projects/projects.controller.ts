import type { Request, RequestHandler } from "express";
import { DomainError } from "../../errors/domain.error.js";
import { createProjectSchema, projectParamsSchema, updateProjectSchema } from "./dto/project.dto.js";
import { projectTypes } from "./project-types.js";
import { toProjectResponse, toProjectTypeResponse } from "./projects.mapper.js";
import type { ProjectsService } from "./projects.service.js";

function projectId(req: Request) {
  const result = projectParamsSchema.safeParse(req.params);
  if (!result.success) throw new DomainError("INVALID_INPUT", "Identificador de projeto inválido.");
  return result.data.projectId;
}

export function projectsController(projects: ProjectsService) {
  const types: RequestHandler = (_req, res) => {
    res.json(projectTypes.map(toProjectTypeResponse));
  };

  const list: RequestHandler = async (_req, res) => {
    res.json((await projects.list(res.locals.userId)).map(toProjectResponse));
  };

  const find: RequestHandler = async (req, res) => {
    res.json(toProjectResponse(await projects.find(res.locals.userId, projectId(req))));
  };

  const create: RequestHandler = async (req, res) => {
    const result = createProjectSchema.safeParse(req.body);
    if (!result.success) throw new DomainError("INVALID_INPUT", result.error.issues[0].message);
    res.status(201).json(toProjectResponse(await projects.create(res.locals.userId, result.data)));
  };

  const update: RequestHandler = async (req, res) => {
    const result = updateProjectSchema.safeParse(req.body);
    if (!result.success) throw new DomainError("INVALID_INPUT", result.error.issues[0].message);
    res.json(toProjectResponse(await projects.update(res.locals.userId, projectId(req), result.data)));
  };

  const remove: RequestHandler = async (req, res) => {
    await projects.delete(res.locals.userId, projectId(req));
    res.status(204).end();
  };

  return { types, list, find, create, update, remove };
}
