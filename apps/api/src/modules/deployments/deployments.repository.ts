import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";

export const activeStatuses = ["QUEUED", "BUILDING", "DEPLOYING"] as const;
const responseSelect = {
  id: true, tipo: true, status: true, imageTag: true, motivoDaFalha: true, startedAt: true, finishedAt: true,
} as const;
export type DeploymentRecord = Prisma.DeploymentGetPayload<{ select: typeof responseSelect }>;

const jobSelect = {
  ...responseSelect,
  projectId: true, runId: true, dispatchStartedAt: true, deployStartedAt: true,
  project: {
    select: {
      repositorio: true, branch: true, tipo: true, portaInterna: true, portaExterna: true,
      pastaDeSaida: true, comandoDeInicio: true, pastaRaiz: true,
      user: { select: { githubConnection: { select: { installationId: true } } } },
    },
  },
} as const;
export type DeploymentJob = Prisma.DeploymentGetPayload<{ select: typeof jobSelect }>;

export async function lockOwnedProject(transaction: Prisma.TransactionClient, userId: string, projectId: string) {
  const rows = await transaction.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Project" WHERE id = ${projectId}::uuid AND "userId" = ${userId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

export async function hasActiveDeployment(transaction: Prisma.TransactionClient, projectId: string) {
  return (await transaction.deployment.findFirst({
    where: { projectId, status: { in: [...activeStatuses] } }, select: { id: true },
  })) !== null;
}

export class DeploymentsRepository {
  constructor(private readonly db: PrismaClient) {}

  enqueue(userId: string, projectId: string) {
    return this.db.$transaction(async (tx) => {
      if (!await lockOwnedProject(tx, userId, projectId)) return null;
      const pending = await tx.deployment.findFirst({
        where: { projectId, status: { in: [...activeStatuses] } }, select: responseSelect,
      });
      if (pending) return pending;
      const id = randomUUID();
      return tx.deployment.create({
        data: { id, projectId, tipo: "DEPLOY", imageTag: `deploy-${id}` }, select: responseSelect,
      });
    });
  }

  async status(userId: string, projectId: string) {
    const row = await this.db.project.findUnique({ where: { id: projectId, userId }, select: { id: true } });
    if (!row) return null;
    const latest = { orderBy: [{ startedAt: "desc" }, { id: "desc" }], select: responseSelect } as const;
    const orderBy = [...latest.orderBy];
    const [atual, online] = await Promise.all([
      this.db.deployment.findFirst({ ...latest, orderBy, where: { projectId } }),
      this.db.deployment.findFirst({ ...latest, orderBy, where: { projectId, status: "ONLINE" } }),
    ]);
    return { atual, online };
  }

  active() {
    return this.db.deployment.findMany({
      where: { status: { in: [...activeStatuses] } }, select: { id: true, status: true },
      orderBy: [{ startedAt: "asc" }, { id: "asc" }],
    });
  }

  job(id: string) {
    return this.db.deployment.findUnique({ where: { id }, select: jobSelect });
  }

  async claimDispatch(id: string, now: Date) {
    return (await this.db.deployment.updateMany({
      where: { id, status: "QUEUED", dispatchStartedAt: null }, data: { status: "BUILDING", dispatchStartedAt: now },
    })).count === 1;
  }

  async runFound(id: string, runId: bigint) {
    await this.db.deployment.updateMany({ where: { id, status: "BUILDING", runId: null }, data: { runId } });
  }

  async deploy(id: string, now: Date) {
    await this.db.deployment.updateMany({
      where: { id, status: "BUILDING" }, data: { status: "DEPLOYING", deployStartedAt: now },
    });
  }

  async finish(id: string, status: "FAILED" | "ONLINE", motivoDaFalha: string | null) {
    await this.db.deployment.updateMany({
      where: { id, status: { in: [...activeStatuses] } },
      data: { status, motivoDaFalha, finishedAt: new Date() },
    });
  }

  encryptedEnvironment(projectId: string) {
    return this.db.envVar.findMany({
      where: { projectId }, orderBy: { key: "asc" },
      select: { key: true, valueEncrypted: true, iv: true, authTag: true },
    });
  }

  withWorkerLock(id: string, timeout: number, work: () => Promise<void>) {
    return this.db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtextextended(${`deployment:${id}`}, 0)) AS acquired
      `;
      if (row?.acquired) await work();
    }, { timeout });
  }
}
