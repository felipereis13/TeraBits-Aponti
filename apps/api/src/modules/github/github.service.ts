import { createHash, randomBytes } from "node:crypto";
import { GithubRequestError, type GithubClient } from "../../adapters/github-client.js";
import { DomainError } from "../../errors/domain.error.js";
import type { BranchesParamsDto } from "./dto/branches-params.dto.js";
import type { GithubCallbackDto } from "./dto/github-callback.dto.js";
import type { GithubRepository } from "./github.repository.js";

const stateLifetime = 10 * 60 * 1000;

export class GithubService {
  constructor(
    private readonly repository: GithubRepository,
    private readonly client?: GithubClient,
  ) {}

  installationUrl() {
    return this.github().installationUrl();
  }

  async authorize(userId: string) {
    const github = this.github();
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const stateHash = createHash("sha256").update(state).digest("hex");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    await this.repository.saveState(userId, stateHash, verifier, new Date(Date.now() + stateLifetime));
    return github.authorizationUrl(state, challenge);
  }

  async connect(userId: string, input: GithubCallbackDto) {
    const github = this.github();
    const stateHash = createHash("sha256").update(input.state).digest("hex");
    const state = await this.repository.consumeState(userId, stateHash);
    if (!state) {
      throw new DomainError("GITHUB_INVALID_STATE", "A autorização é inválida ou expirou. Reconecte o GitHub.");
    }

    const installations = await this.callGithub(async () => {
      const token = await github.exchangeCode(input.code, state.codeVerifier);
      return github.userInstallations(token);
    });
    if (input.installation_id === undefined && installations.length > 1) {
      throw new DomainError("GITHUB_AMBIGUOUS_INSTALLATION", "Há mais de uma instalação autorizada. Reconecte o GitHub usando uma conta com uma única instalação acessível.");
    }
    const installation = input.installation_id === undefined
      ? installations[0]
      : installations.find(({ id }) => id === input.installation_id);
    if (!installation) {
      throw new DomainError("GITHUB_INSTALLATION_FORBIDDEN", "A conta do GitHub não tem acesso a essa instalação.");
    }
    return this.repository.saveConnection(userId, BigInt(installation.id), installation.accountLogin);
  }

  connection(userId: string) {
    return this.repository.findConnection(userId);
  }

  async repositories(userId: string) {
    const github = this.github();
    const installationId = await this.installationId(userId);
    return this.callGithub(async () => github.repositories(await github.installationToken(installationId)));
  }

  async branches(userId: string, { owner, repo }: BranchesParamsDto) {
    const github = this.github();
    const installationId = await this.installationId(userId);
    return this.callGithub(async () => {
      const token = await github.installationToken(installationId);
      const repositories = await github.repositories(token);
      const fullName = `${owner}/${repo}`.toLowerCase();
      if (!repositories.some((repository) => repository.fullName.toLowerCase() === fullName)) {
        throw new DomainError("NOT_FOUND", "Repositório indisponível nesta instalação.");
      }
      return github.branches(token, owner, repo);
    });
  }

  private github() {
    if (!this.client) {
      throw new DomainError("GITHUB_UNAVAILABLE", "A integração com o GitHub ainda não está configurada.");
    }
    return this.client;
  }

  private async installationId(userId: string) {
    const installation = await this.repository.findInstallation(userId);
    if (!installation) throw new DomainError("GITHUB_NOT_CONNECTED", "Conecte o GitHub para continuar.");
    return installation.installationId;
  }

  private async callGithub<T>(operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof GithubRequestError)) throw error;
      if (error.status === 404) {
        throw new DomainError("NOT_FOUND", "O GitHub não encontrou o recurso ou revogou o acesso.");
      }
      throw new DomainError("GITHUB_UPSTREAM_ERROR", "O GitHub não concluiu a solicitação. Tente novamente.");
    }
  }
}
