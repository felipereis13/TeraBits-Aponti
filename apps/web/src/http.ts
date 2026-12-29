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

export interface ProjectInput {
  nome: string;
  repositorio: string;
  branch: string;
  tipo: string;
  portaInterna: number;
  pastaDeSaida: string | null;
  comandoDeInicio: string | null;
  pastaRaiz: string | null;
}

export interface Project extends ProjectInput {
  id: string;
  portaExterna: number;
}

export interface ProjectType {
  tipo: string;
  testado: boolean;
}

export interface DeploymentStep {
  ordem: number;
  nome: string;
  status: "PENDENTE" | "EM_ANDAMENTO" | "SUCESSO" | "FALHA" | "NAO_EXECUTADA";
  mensagemDeErro: string | null;
  trechoDoLog: string | null;
}
export type LogLine = { instante: string; texto: string };

export interface Deployment {
  gatilho: "PRIMEIRO_DEPLOY" | "DEPLOY_MANUAL" | "ROLLBACK" | null;
  commitSha: string | null;
  ficouOnlineEm: string | null;
  id: string;
  tipo: "DEPLOY" | "ROLLBACK";
  status: "QUEUED" | "BUILDING" | "DEPLOYING" | "ONLINE" | "FAILED";
  imageTag: string;
  motivoDaFalha: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface DeploymentStatus {
  atual: Deployment | null;
  online: Deployment | null;
}

export interface EnvVar {
  id: string;
  key: string;
  value: "••••••";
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
  options: { body?: object; method?: "POST" | "PATCH" | "PUT" | "DELETE"; token?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (options.body) headers.set("Content-Type", "application/json");
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);

  const response = await fetch(`/api${path}`, {
    method: options.method ?? (options.body ? "POST" : "GET"),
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

  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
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
  projectTypes: (signal: AbortSignal) => request<ProjectType[]>("/project-types", { signal }),
  projects: (token: string, signal: AbortSignal) => request<Project[]>("/projects", { token, signal }),
  project: (token: string, projectId: string, signal: AbortSignal) =>
    request<Project>(`/projects/${encodeURIComponent(projectId)}`, { token, signal }),
  createProject: (token: string, body: ProjectInput) => request<Project>("/projects", { token, body }),
  updateProject: (token: string, projectId: string, body: Partial<ProjectInput>) =>
    request<Project>(`/projects/${encodeURIComponent(projectId)}`, { token, body, method: "PATCH" }),
  deleteProject: (token: string, projectId: string) =>
    request<void>(`/projects/${encodeURIComponent(projectId)}`, { token, method: "DELETE" }),
  history: (token: string, id: string, signal: AbortSignal) =>
    request<Deployment[]>(`/projects/${id}/deployments`, { token, signal }),
  deployment: (token: string, id: string, deploymentId: string, signal: AbortSignal) =>
    request<Deployment & { etapas: DeploymentStep[] }>(`/projects/${id}/deployments/${deploymentId}`, { token, signal }),
  rollback: (token: string, id: string, deploymentId: string) =>
    request<Deployment>(`/projects/${id}/rollbacks`, { token, body: { deploymentId } }),
  logs: (token: string, id: string, signal: AbortSignal) =>
    request<{ linhas: LogLine[] }>(`/projects/${id}/logs`, { token, signal }),
  deployProject: (token: string, projectId: string) =>
    request<Deployment>(`/projects/${encodeURIComponent(projectId)}/deploy`, { token, method: "POST" }),
  deploymentStatus: (token: string, projectId: string, signal: AbortSignal) =>
    request<DeploymentStatus>(`/projects/${encodeURIComponent(projectId)}/deployments/status`, { token, signal }),
  envVars: (token: string, projectId: string, signal: AbortSignal) =>
    request<EnvVar[]>(`/projects/${encodeURIComponent(projectId)}/env-vars`, { token, signal }),
  upsertEnvVar: (token: string, projectId: string, body: { key: string; value: string }) =>
    request<EnvVar>(`/projects/${encodeURIComponent(projectId)}/env-vars`, { token, body, method: "PUT" }),
  deleteEnvVar: (token: string, projectId: string, id: string) =>
    request<void>(`/projects/${encodeURIComponent(projectId)}/env-vars/${encodeURIComponent(id)}`, { token, method: "DELETE" }),
};
