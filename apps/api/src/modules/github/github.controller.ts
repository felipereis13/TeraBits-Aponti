import type { RequestHandler } from "express";
import { DomainError } from "../../errors/domain.error.js";
import { branchesParamsSchema, type BranchesParamsDto } from "./dto/branches-params.dto.js";
import { githubCallbackSchema, type GithubCallbackDto } from "./dto/github-callback.dto.js";
import {
  toBranchResponse,
  toGithubConnectionResponse,
  toGithubUrlResponse,
  toRepositoryResponse,
} from "./github.mapper.js";
import type { GithubService } from "./github.service.js";

export function githubController(github: GithubService) {
  const install: RequestHandler = (_req, res) => {
    res.json(toGithubUrlResponse(github.installationUrl()));
  };

  const authorize: RequestHandler = async (_req, res) => {
    res.json(toGithubUrlResponse(await github.authorize(res.locals.userId)));
  };

  const callback: RequestHandler = async (req, res) => {
    const parsed = githubCallbackSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new DomainError("INVALID_INPUT", "Retorno do GitHub inválido. Reconecte o GitHub.");
    }
    const input: GithubCallbackDto = parsed.data;
    const connection = await github.connect(res.locals.userId, input);
    res.json(toGithubConnectionResponse(connection));
  };

  const connection: RequestHandler = async (_req, res) => {
    res.json(toGithubConnectionResponse(await github.connection(res.locals.userId)));
  };

  const repositories: RequestHandler = async (_req, res) => {
    const items = await github.repositories(res.locals.userId);
    res.json(items.map(toRepositoryResponse));
  };

  const branches: RequestHandler = async (req, res) => {
    const parsed = branchesParamsSchema.safeParse(req.params);
    if (!parsed.success) throw new DomainError("INVALID_INPUT", "Nome de repositório inválido.");
    const input: BranchesParamsDto = parsed.data;
    const items = await github.branches(res.locals.userId, input);
    res.json(items.map(toBranchResponse));
  };

  return { install, authorize, callback, connection, repositories, branches };
}
