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

  async installationToken(installationId: bigint) {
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
        body: JSON.stringify({ permissions: { contents: "read", metadata: "read" } }),
      },
    );
    return value.token;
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
    const result = schema.safeParse(await response.json().catch(() => null));
    if (!result.success) throw new GithubRequestError();
    return { value: result.data, hasNext: /;\s*rel="next"/i.test(response.headers.get("Link") ?? "") };
  }
}
