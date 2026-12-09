import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { EnvVarCrypto } from "./env-var-crypto.js";

const summarySelect = { id: true, key: true } as const;

export class EnvVarsRepository {
  constructor(private readonly db: PrismaClient) {}

  ownProject(userId: string, projectId: string) {
    return this.db.project.findUnique({ where: { id: projectId, userId }, select: { id: true } });
  }

  list(userId: string, projectId: string) {
    return this.db.project.findUnique({
      where: { id: projectId, userId },
      select: { envVars: { select: summarySelect, orderBy: { key: "asc" } } },
    });
  }

  find(userId: string, projectId: string, id: string) {
    return this.db.envVar.findUnique({
      where: { id, projectId, project: { userId } },
      select: summarySelect,
    });
  }

  async upsert(userId: string, projectId: string, key: string, encrypted: ReturnType<EnvVarCrypto["encrypt"]>) {
    const { valueEncrypted, iv, authTag } = encrypted;
    const [envVar] = await this.db.$queryRaw<{ id: string; key: string }[]>`
      INSERT INTO "EnvVar" ("id", "projectId", "key", "valueEncrypted", "iv", "authTag")
      SELECT ${randomUUID()}::uuid, "id", ${key}, ${valueEncrypted}, ${iv}, ${authTag}
      FROM "Project"
      WHERE "id" = ${projectId}::uuid AND "userId" = ${userId}::uuid
      FOR KEY SHARE
      ON CONFLICT ("projectId", "key") DO UPDATE SET
        "valueEncrypted" = EXCLUDED."valueEncrypted",
        "iv" = EXCLUDED."iv",
        "authTag" = EXCLUDED."authTag"
      RETURNING "id", "key"
    `;
    return envVar;
  }

  async delete(userId: string, projectId: string, id: string) {
    const result = await this.db.envVar.deleteMany({ where: { id, projectId, project: { userId } } });
    return result.count === 1;
  }
}
