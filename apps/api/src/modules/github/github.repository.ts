import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";

export class GithubRepository {
  constructor(private readonly db: PrismaClient) {}

  findConnection(userId: string) {
    return this.db.githubConnection.findUnique({ where: { userId }, select: { accountLogin: true } });
  }

  findInstallation(userId: string) {
    return this.db.githubConnection.findUnique({ where: { userId }, select: { installationId: true } });
  }

  saveConnection(userId: string, installationId: bigint, accountLogin: string) {
    const fields = { installationId, accountLogin };
    return this.db.githubConnection.upsert({
      where: { userId },
      create: { userId, ...fields },
      update: fields,
      select: { accountLogin: true },
    });
  }

  saveState(userId: string, stateHash: string, codeVerifier: string, expiresAt: Date) {
    const fields = { stateHash, codeVerifier, expiresAt };
    return this.db.githubState.upsert({
      where: { userId },
      create: { userId, ...fields },
      update: fields,
      select: { userId: true },
    });
  }

  async consumeState(userId: string, stateHash: string) {
    try {
      return await this.db.githubState.delete({
        where: { userId, stateHash, expiresAt: { gt: new Date() } },
        select: { codeVerifier: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return null;
      throw error;
    }
  }
}
