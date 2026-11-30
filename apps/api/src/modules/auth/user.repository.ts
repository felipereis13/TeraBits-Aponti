import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";

const publicFields = { id: true, email: true, createdAt: true } as const;

export class UserRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(email: string, passwordHash: string) {
    try {
      return await this.db.user.create({ data: { email, passwordHash }, select: publicFields });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
      throw error;
    }
  }

  findCredentials(email: string) {
    return this.db.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } });
  }

  findPublicProfile(id: string) {
    return this.db.user.findUnique({ where: { id }, select: publicFields });
  }
}
