import type {
  BranchResponseDto,
  GithubConnectionResponseDto,
  GithubUrlResponseDto,
  RepositoryResponseDto,
} from "./dto/github-response.dto.js";

export function toGithubConnectionResponse(connection: { accountLogin: string } | null): GithubConnectionResponseDto {
  return { accountLogin: connection?.accountLogin ?? null, conectado: connection !== null };
}

export function toRepositoryResponse(repo: RepositoryResponseDto): RepositoryResponseDto {
  return { fullName: repo.fullName, private: repo.private, defaultBranch: repo.defaultBranch };
}

export function toBranchResponse(branch: BranchResponseDto): BranchResponseDto {
  return { name: branch.name };
}

export function toGithubUrlResponse(url: string): GithubUrlResponseDto {
  return { url };
}
