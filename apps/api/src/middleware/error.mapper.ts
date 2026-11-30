import type { ErrorResponseDto } from "./dto/error-response.dto.js";

export function toErrorResponse(code: string, message: string): ErrorResponseDto {
  return { error: { code, message } };
}
