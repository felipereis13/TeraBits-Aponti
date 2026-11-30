export interface Credentials {
  email: string;
  password: string;
}

export interface Profile {
  id: string;
  email: string;
  createdAt: string;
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
  options: { body?: Credentials; token?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (options.body) headers.set("Content-Type", "application/json");
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);

  const response = await fetch(`/api${path}`, {
    method: options.body ? "POST" : "GET",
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
};
