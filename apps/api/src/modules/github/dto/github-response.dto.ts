export type GithubConnectionResponseDto = {
  accountLogin: string | null;
  conectado: boolean;
};

export type RepositoryResponseDto = {
  fullName: string;
  private: boolean;
  defaultBranch: string;
};

export type BranchResponseDto = {
  name: string;
};

export type GithubUrlResponseDto = {
  url: string;
};
