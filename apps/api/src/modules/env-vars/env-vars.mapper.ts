import type { EnvVarResponseDto } from "./dto/env-var-response.dto.js";

export function toEnvVarResponse(envVar: Pick<EnvVarResponseDto, "id" | "key">): EnvVarResponseDto {
  return { id: envVar.id, key: envVar.key, value: "••••••" };
}
