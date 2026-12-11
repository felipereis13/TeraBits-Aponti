import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { hasActiveDeployment, lockOwnedProject } from "../deployments/deployments.repository.js";

const projectSelect = {
  id: true,
  nome: true,
  repositorio: true,
  branch: true,
  tipo: true,
  portaInterna: true,
  portaExterna: true,
  pastaDeSaida: true,
  comandoDeInicio: true,
  pastaRaiz: true,
} as const;

type ProjectRecord = Prisma.ProjectGetPayload<{ select: typeof projectSelect }>;
type ProjectSettings = Omit<ProjectRecord, "id" | "portaExterna">;
const maxProjectsPerUser = 10;

export class ProjectsRepository {
  constructor(private readonly db: PrismaClient) {}

  list(userId: string) {
    return this.db.project.findMany({ where: { userId }, select: projectSelect, orderBy: [{ nome: "asc" }, { id: "asc" }] });
  }

  find(userId: string, id: string) {
    return this.db.project.findUnique({ where: { id, userId }, select: projectSelect });
  }

  create(userId: string, settings: ProjectSettings) {
    return this.db.$transaction(async (transaction) => {
      // All project allocations share this transaction-scoped database lock.
      await transaction.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(4000, 4099)`;
      const [available] = await transaction.$queryRaw<{ port: number }[]>`
        SELECT port
        FROM generate_series(4000, 4099) AS ports(port)
        WHERE NOT EXISTS (SELECT 1 FROM "Project" WHERE "portaExterna" = port)
        ORDER BY port
        LIMIT 1
      `;
      if (!available) return { status: "ports_exhausted" } as const;
      const projectCount = await transaction.project.count({ where: { userId } });
      if (projectCount >= maxProjectsPerUser) return { status: "user_limit" } as const;
      const project = await transaction.project.create({
        data: { userId, ...settings, portaExterna: available.port },
        select: projectSelect,
      });
      return { status: "created", project } as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async update(userId: string, previous: ProjectRecord, settings: Partial<ProjectSettings>) {
    try {
      return await this.db.$transaction(async (tx) => {
        const { id, repositorio, branch, tipo, pastaDeSaida, comandoDeInicio, pastaRaiz, portaInterna } = previous;
        if (!await lockOwnedProject(tx, userId, id)) return { status: "missing" } as const;
        if (await hasActiveDeployment(tx, id)) return { status: "active" } as const;
        const project = await tx.project.update({
          where: { id, userId, repositorio, branch, tipo, pastaDeSaida, comandoDeInicio, pastaRaiz, portaInterna },
          data: settings, select: projectSelect,
        });
        return { status: "updated", project } as const;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return { status: "changed" } as const;
      throw error;
    }
  }

  delete(userId: string, id: string, cleanup?: () => Promise<void>) {
    return this.db.$transaction(async (tx) => {
      if (!await lockOwnedProject(tx, userId, id)) return "missing";
      if (await hasActiveDeployment(tx, id)) return "active";
      if (cleanup) await cleanup();
      else if (await tx.deployment.findFirst({ where: { projectId: id }, select: { id: true } })) return "ssh_unavailable";
      await tx.project.delete({ where: { id, userId }, select: { id: true } });
      return "removed";
    }, { timeout: 35_000 });
  }
}
