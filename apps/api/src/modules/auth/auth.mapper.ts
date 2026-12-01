import type { AuthResponseDto, ProfileResponseDto, UserResponseDto } from "./dto/auth-response.dto.js";

export function toAuthResponse(token: string): AuthResponseDto {
  return { token };
}

export function toProfileResponse(user: UserResponseDto & { createdAt: Date }): ProfileResponseDto {
  return { id: user.id, email: user.email, createdAt: user.createdAt.toISOString() };
}
