export interface Credentials {
  email: string;
  password: string;
}

export interface Profile {
  id: string;
  email: string;
  createdAt: string;
}

export interface GithubConnection {
  accountLogin: string | null;
  conectado: boolean;
}

export interface GithubRepository {
  fullName: string;
  private: boolean;
  defaultBranch: string;
}

export interface GithubBranch {
  name: string;
}

export interface GithubCallback {
  code: string;
  state: string;
  installation_id?: string;
}

interface ApiErrorBody {
  error?: { message?: unknown };
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(
  path: string,
  options: { body?: Credentials | GithubCallback; method?: "POST"; token?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (options.body) headers.set("Content-Type", "application/json");
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);

  const response = await fetch(`/api${path}`, {
    method: options.body ? "POST" : options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
    cache: "no-store",
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as ApiErrorBody | null;
    const message = payload?.error?.message;
    throw new HttpError(
      response.status,
      typeof message === "string" && message ? message : "O servidor não respondeu como esperado. Tente novamente.",
    );
  }

  return response.json() as Promise<T>;
}

export const api = {
  register: (body: Credentials, signal: AbortSignal) => request<Profile>("/auth/register", { body, signal }),
  login: (body: Credentials, signal: AbortSignal) => request<{ token: string }>("/auth/login", { body, signal }),
  me: (token: string, signal: AbortSignal) => request<Profile>("/me", { token, signal }),
  githubInstall: (token: string) => request<{ url: string }>("/github/install", { token, method: "POST" }),
  githubAuthorize: (token: string) => request<{ url: string }>("/github/authorize", { token, method: "POST" }),
  githubCallback: (token: string, body: GithubCallback) =>
    request<GithubConnection>("/github/callback", { token, body }),
  githubConnection: (token: string, signal: AbortSignal) =>
    request<GithubConnection>("/github/connection", { token, signal }),
  githubRepositories: (token: string, signal: AbortSignal) =>
    request<GithubRepository[]>("/github/repositories", { token, signal }),
  githubBranches: (token: string, fullName: string, signal: AbortSignal) => {
    const path = fullName.split("/").map(encodeURIComponent).join("/");
    return request<GithubBranch[]>(`/github/repositories/${path}/branches`, { token, signal });
  },
};
