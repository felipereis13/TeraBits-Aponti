import type { KeyObject } from "node:crypto";
import { SignJWT } from "jose";
import { z } from "zod";

const apiOrigin = "https://api.github.com";
const githubOrigin = "https://github.com";
const apiVersion = "2026-03-10";
const tokenSchema = z.string().min(1);
const installationSchema = z.object({
  id: z.int().positive(),
  account: z.object({ login: z.string().min(1) }),
  suspended_at: z.string().nullable().optional(),
});
const repositorySchema = z.object({
  full_name: z.string().min(1),
  private: z.boolean(),
  default_branch: z.string(),
});
const branchSchema = z.object({ name: z.string().min(1) });
const runSchema = z.object({
  id: z.int().positive(), display_title: z.string(), status: z.string(), conclusion: z.string().nullable(),
});
export type WorkflowRun = z.infer<typeof runSchema>;
export type BuildWorkflowConfig = { owner: string; repo: string; workflow: string; ref: string; installationId: bigint };
export type BuildInputs = {
  owner: string; repo: string; ref: string; tipo: string; installationId: string; imagem: string; tag: string;
  pastaDeSaida: string; comandoDeInicio: string; pastaRaiz: string;
};

export type GithubConfig = {
  appId: string;
  slug: string;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  privateKey: KeyObject;
};

export class GithubRequestError extends Error {
  constructor(public readonly status?: number) {
    super("Falha na comunicação com o GitHub.");
  }
}

export class GithubClient {
  constructor(
    private readonly config: GithubConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  installationUrl() {
    return new URL(`/apps/${encodeURIComponent(this.config.slug)}/installations/new`, githubOrigin).href;
  }

  authorizationUrl(state: string, challenge: string) {
    const url = new URL("/login/oauth/authorize", githubOrigin);
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.config.callbackUrl,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    return url.href;
  }

  async exchangeCode(code: string, verifier: string) {
    const { value } = await this.request(
      new URL("/login/oauth/access_token", githubOrigin),
      z.object({ access_token: tokenSchema }),
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          redirect_uri: this.config.callbackUrl,
          code,
          code_verifier: verifier,
        }),
      },
    );
    return value.access_token;
  }

  async userInstallations(token: string) {
    const pages = await this.pages(
      "/user/installations",
      token,
      z.object({ installations: z.array(installationSchema) }),
    );
    return pages.flatMap((page) => page.installations)
      .filter((installation) => !installation.suspended_at)
      .map((installation) => ({ id: installation.id, accountLogin: installation.account.login }));
  }

  async installationToken(installationId: bigint, workflowRepo?: string) {
    const now = Math.floor(Date.now() / 1000);
    const jwt = await new SignJWT({})
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(this.config.appId)
      .setIssuedAt(now - 60)
      .setExpirationTime(now + 540)
      .sign(this.config.privateKey);
    const { value } = await this.request(
      new URL(`/app/installations/${installationId}/access_tokens`, apiOrigin),
      z.object({ token: tokenSchema }),
      {
        method: "POST",
        headers: { ...this.apiHeaders(jwt), "Content-Type": "application/json" },
        body: JSON.stringify(workflowRepo
          ? { repositories: [workflowRepo], permissions: { actions: "write" } }
          : { permissions: { contents: "read", metadata: "read" } }),
      },
    );
    return value.token;
  }

  private workflowPath(config: BuildWorkflowConfig) {
    return `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/actions`;
  }

  async resolveCommit(installation: bigint, repo: string, branch: string) {
    const token = await this.installationToken(installation);
    const path = repo.split("/").map(encodeURIComponent).join("/");
    const url = new URL(`/repos/${path}/commits/${encodeURIComponent(branch)}`, apiOrigin);
    return (await this.request(url, z.object({ sha: z.string().regex(/^[0-9a-f]{40}$/) }), {
      headers: this.apiHeaders(token),
    })).value.sha;
  }

  async dispatchBuild(config: BuildWorkflowConfig, inputs: BuildInputs) {
    const token = await this.installationToken(config.installationId, config.repo);
    const url = new URL(`${this.workflowPath(config)}/workflows/${encodeURIComponent(config.workflow)}/dispatches`, apiOrigin);
    const response = await this.fetchResponse(url, {
      method: "POST",
      headers: { ...this.apiHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({ ref: config.ref, inputs }),
    });
    if (response.status === 204) return null;
    const result = z.object({ workflow_run_id: z.int().positive() }).safeParse(await response.json().catch(() => null));
    if (!result.success) return null;
    return BigInt(result.data.workflow_run_id);
  }

  async findBuildRun(config: BuildWorkflowConfig, tag: string, startedAt: Date) {
    const token = await this.installationToken(config.installationId, config.repo);
    const params = new URLSearchParams({
      event: "workflow_dispatch", created: `>=${new Date(startedAt.getTime() - 60_000).toISOString()}`,
    });
    const path = `${this.workflowPath(config)}/workflows/${encodeURIComponent(config.workflow)}/runs?${params}`;
    const pages = await this.pages(path, token, z.object({ workflow_runs: z.array(runSchema) }));
    const run = pages.flatMap(({ workflow_runs }) => workflow_runs).find(({ display_title }) => display_title === `Build ${tag}`);
    return run ? BigInt(run.id) : null;
  }

  async buildRun(config: BuildWorkflowConfig, runId: bigint) {
    const token = await this.installationToken(config.installationId, config.repo);
    const url = new URL(`${this.workflowPath(config)}/runs/${runId}`, apiOrigin);
    return (await this.request(url, runSchema, { headers: this.apiHeaders(token) })).value;
  }

  async hasLanguageFailure(config: BuildWorkflowConfig, runId: bigint) {
    return (await this.buildLog(config, runId)).includes("LINGUAGEM_NAO_DETECTADA: escolha o tipo manualmente ou informe a pasta raiz");
  }

  async buildLog(config: BuildWorkflowConfig, runId: bigint) {
    const token = await this.installationToken(config.installationId, config.repo);
    const root = this.workflowPath(config);
    const jobs = await this.pages(`${root}/runs/${runId}/jobs`, token, z.object({
      jobs: z.array(z.object({
        id: z.int().positive(), name: z.string(),
        steps: z.array(z.object({ name: z.string(), number: z.int().positive() })).optional(),
      })),
    }));
    const job = jobs.flatMap((page) => page.jobs).find(({ name }) => name === "Build e publicação");
    const step = job?.steps?.find(({ name }) => name === "Executar pack build");
    if (!job) return "";
    const url = new URL(`${root}/jobs/${job.id}/${step ? `steps/${step.number}/` : ""}logs`, apiOrigin);
    const response = await this.fetcher(url, {
      headers: this.apiHeaders(token), redirect: "manual", signal: AbortSignal.timeout(10_000),
    });
    const location = response.headers.get("location");
    if (response.status !== 302 || !location?.startsWith("https://")) return "";
    const logs = await this.fetcher(location, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!logs.ok || !logs.body) return "";
    const reader = logs.body.getReader();
    const decoder = new TextDecoder();
    let recent = "";
    let size = 0;
    try {
      while (size < 8 * 1024 * 1024) {
        const { done, value } = await reader.read();
        if (done) return recent + decoder.decode();
        size += value.byteLength;
        recent += decoder.decode(value, { stream: true });
        recent = recent.slice(-32_000);
      }
      return recent;
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }

  async repositories(token: string) {
    const pages = await this.pages(
      "/installation/repositories",
      token,
      z.object({ repositories: z.array(repositorySchema) }),
    );
    return pages.flatMap((page) => page.repositories).map((repo) => ({
      fullName: repo.full_name,
      private: repo.private,
      defaultBranch: repo.default_branch,
    }));
  }

  async branches(token: string, owner: string, repo: string) {
    const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`;
    const pages = await this.pages(path, token, z.array(branchSchema));
    return pages.flat();
  }

  private apiHeaders(token: string) {
    return { Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": apiVersion };
  }

  private async pages<T>(path: string, token: string, schema: z.ZodType<T>) {
    const pages: T[] = [];
    const url = new URL(path, apiOrigin);
    url.searchParams.set("per_page", "100");
    for (let page = 1; ; page++) {
      url.searchParams.set("page", String(page));
      const { value, hasNext } = await this.request(url, schema, { headers: this.apiHeaders(token) });
      pages.push(value);
      if (!hasNext) return pages;
    }
  }

  private async request<T>(url: URL, schema: z.ZodType<T>, init: RequestInit) {
    const response = await this.fetchResponse(url, init);
    const result = schema.safeParse(await response.json().catch(() => null));
    if (!result.success) throw new GithubRequestError();
    return { value: result.data, hasNext: /;\s*rel="next"/i.test(response.headers.get("Link") ?? "") };
  }

  private async fetchResponse(url: URL, init: RequestInit) {
    const headers = new Headers(init.headers);
    headers.set("Accept", url.origin === apiOrigin ? "application/vnd.github+json" : "application/json");
    let response: Response;
    try {
      response = await this.fetcher(url, {
        ...init,
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GithubRequestError();
    }
    if (!response.ok) throw new GithubRequestError(response.status);
    return response;
  }
}
