import { argon2id, hash, verify } from "argon2";
import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { ApiError } from "../errors.js";
import type { LoginRateLimitRepository } from "../repositories/login-rate-limit.js";
import type { UserRepository } from "../repositories/users.js";

const issuer = "terabits-api";
const userId = z.uuid();

export class AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly loginRateLimit: LoginRateLimitRepository,
    private readonly secret: Uint8Array,
    private readonly dummyHash: string,
  ) {}

  async register(email: string, password: string) {
    const passwordHash = await hash(password, { type: argon2id });
    const user = await this.users.create(email, passwordHash);
    if (!user) throw new ApiError(409, "EMAIL_ALREADY_REGISTERED", "E-mail já cadastrado.");
    return user;
  }

  async login(email: string, password: string, ip: string) {
    if (!(await this.loginRateLimit.consume(ip))) {
      throw new ApiError(429, "LOGIN_RATE_LIMITED", "Muitas tentativas de login. Tente novamente em instantes.");
    }

    const user = await this.users.findCredentials(email);
    const matches = await verify(user?.passwordHash ?? this.dummyHash, password);
    if (!user || !matches) throw new ApiError(401, "INVALID_CREDENTIALS", "Credenciais inválidas.");

    return new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user.id)
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(this.secret);
  }

  async verifyToken(token: string) {
    try {
      const { payload } = await jwtVerify(token, this.secret, {
        issuer,
        algorithms: ["HS256"],
        requiredClaims: ["exp", "iat", "sub"],
      });
      return userId.parse(payload.sub);
    } catch {
      throw new ApiError(401, "UNAUTHORIZED", "Autenticação necessária.");
    }
  }

  async profile(id: string) {
    const user = await this.users.findPublicProfile(id);
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Autenticação necessária.");
    return user;
  }
}
