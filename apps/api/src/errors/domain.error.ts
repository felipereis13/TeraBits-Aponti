export type DomainErrorCode =
  | "DATABASE_UNAVAILABLE"
  | "EMAIL_ALREADY_REGISTERED"
  | "GITHUB_AMBIGUOUS_INSTALLATION"
  | "GITHUB_INSTALLATION_FORBIDDEN"
  | "GITHUB_INVALID_STATE"
  | "GITHUB_NOT_CONNECTED"
  | "GITHUB_UNAVAILABLE"
  | "GITHUB_UPSTREAM_ERROR"
  | "INVALID_CREDENTIALS"
  | "INVALID_INPUT"
  | "LOGIN_RATE_LIMITED"
  | "NOT_FOUND"
  | "UNAUTHORIZED";

export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
  }
}
