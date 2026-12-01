export type AuthResponseDto = {
  token: string;
};

export type UserResponseDto = {
  id: string;
  email: string;
};

export type ProfileResponseDto = UserResponseDto & {
  createdAt: string;
};
