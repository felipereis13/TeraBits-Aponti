import { DomainError } from "../../errors/domain.error.js";
import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";

export const activeStatuses = ["QUEUED", "BUILDING", "DEPLOYING"] as const;
const responseSelect = {
  ficouOnlineEm: true, gatilho: true, commitSha: true,
  rollbackTarget: { select: { id: true, tipo: true, imageTag: true, ficouOnlineEm: true } },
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

function steps(build: boolean) {
  const names = ["Pull da imagem", "Troca do contêiner", "Checagem de saúde"];
  if (build) names.unshift("Build e publicação");
  return { create: names.map((nome, i) => ({ nome, ordem: i + 1 })) };
}

export class DeploymentsRepository {
  constructor(private readonly db: PrismaClient) {}

  enqueue(userId: string, projectId: string, source: { repositorio: string; branch: string }, commitSha?: string) {
    return this.db.$transaction(async (tx) => {
      if (!await lockOwnedProject(tx, userId, projectId)) return null;
      const pending = await tx.deployment.findFirst({
        where: { projectId, status: { in: [...activeStatuses] } }, select: responseSelect,
      });
      if (pending) return pending;
      const unchanged = await tx.project.findFirst({
        where: { id: projectId, repositorio: source.repositorio, branch: source.branch }, select: { id: true },
      });
      if (!unchanged) throw new DomainError("PROJECT_CHANGED", "Atualize o projeto antes de iniciar o deploy.");
      const previous = await tx.deployment.findFirst({ where: { projectId, tipo: "DEPLOY" }, select: { id: true } });
      const id = randomUUID();
      return tx.deployment.create({
        data: { id, projectId, tipo: "DEPLOY", imageTag: `deploy-${id}`, commitSha,
          gatilho: previous ? "DEPLOY_MANUAL" : "PRIMEIRO_DEPLOY", steps: steps(true) }, select: responseSelect,
      });
    });
  }

  owns(userId: string, projectId: string) {
    return this.db.project.findUnique({ where: { id: projectId, userId }, select: { id: true } });
  }

  sourceForDeploy(userId: string, projectId: string) {
    return this.db.project.findUnique({ where: { id: projectId, userId }, select: {
      deployments: { where: { status: { in: [...activeStatuses] } }, take: 1, select: responseSelect },
      id: true, repositorio: true, branch: true, user: { select: { githubConnection: { select: { installationId: true } } } },
    } });
  }

  history(userId: string, projectId: string) {
    return this.db.deployment.findMany({
      where: { projectId, project: { userId } }, select: responseSelect, orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    });
  }

  detail(userId: string, projectId: string, id: string) {
    return this.db.deployment.findFirst({
      where: { id, projectId, project: { userId } },
      select: { ...responseSelect, steps: { orderBy: { ordem: "asc" }, select: {
        ordem: true, nome: true, status: true, startedAt: true, finishedAt: true,
        mensagemDeErro: true, trechoDoLog: true,
      } } },
    });
  }

  rollback(userId: string, projectId: string, id: string, resolve: (row: DeploymentRecord) => string) {
    return this.db.$transaction(async (tx) => {
      if (!await lockOwnedProject(tx, userId, projectId)) return null;
      if (await hasActiveDeployment(tx, projectId)) throw new DomainError("DEPLOYMENT_ACTIVE", "Já existe uma operação ativa.");
      const selected = await tx.deployment.findFirst({ where: { id, projectId }, select: responseSelect });
      if (!selected) return null;
      return tx.deployment.create({
        data: { projectId, tipo: "ROLLBACK", rollbackTargetId: resolve(selected), gatilho: "ROLLBACK",
          status: "DEPLOYING", deployStartedAt: new Date(), steps: steps(false) },
        select: responseSelect,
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
      this.db.deployment.findFirst({ ...latest, orderBy: [{ finishedAt: "desc" }, ...orderBy], where: { projectId, status: "ONLINE" } }),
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
    await this.db.$transaction(async (tx) => {
      const transition = await tx.deployment.updateMany({
        where: { id, status: "BUILDING" }, data: { status: "DEPLOYING", deployStartedAt: now },
      });
      if (transition.count) {
        await tx.deploymentStep.updateMany({
          where: { deploymentId: id, ordem: 1, status: "EM_ANDAMENTO" }, data: { status: "SUCESSO", finishedAt: now },
        });
      }
    });
  }

  async advance(deploymentId: string, ordem: number) {
    const now = new Date();
    await this.db.$transaction([
      this.db.deploymentStep.updateMany({
        where: { deploymentId, ordem: { lt: ordem }, status: "EM_ANDAMENTO" },
        data: { status: "SUCESSO", finishedAt: now },
      }),
      this.db.deploymentStep.updateMany({
        where: { deploymentId, ordem, status: "PENDENTE" }, data: { status: "EM_ANDAMENTO", startedAt: now },
      }),
    ]);
  }

  async finish(id: string, status: "FAILED" | "ONLINE", motivoDaFalha: string | null, trechoDoLog: string | null = null) {
    const finishedAt = new Date();
    await this.db.$transaction(async (tx) => {
      const result = await tx.deployment.updateMany({
        where: { id, status: { in: [...activeStatuses] } },
        data: { status, motivoDaFalha, finishedAt, ficouOnlineEm: status === "ONLINE" ? finishedAt : null },
      });
      if (!result.count) return;
      await tx.deploymentStep.updateMany({
        where: { deploymentId: id, status: "EM_ANDAMENTO" },
        data: { status: status === "ONLINE" ? "SUCESSO" : "FALHA", finishedAt, mensagemDeErro: motivoDaFalha, trechoDoLog },
      });
      await tx.deploymentStep.updateMany({
        where: { deploymentId: id, status: "PENDENTE" }, data: { status: "NAO_EXECUTADA" },
      });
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
