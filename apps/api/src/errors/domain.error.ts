export type DomainErrorCode =
  | "DATABASE_UNAVAILABLE"
  | "EMAIL_ALREADY_REGISTERED"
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
