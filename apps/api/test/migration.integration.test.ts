import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createDatabase } from "../src/database.js";

const url = process.env.TERABITS_TEST_DATABASE_URL;
if (!url || !/^\/terabits_test_[a-f0-9]{32}$/.test(new URL(url).pathname)) throw Error("Use npm test");
const db = createDatabase(url);
const projectId = randomUUID();
const other = randomUUID();
const userId = randomUUID();
const id = randomUUID();
const build = { id, projectId, tipo: "DEPLOY", status: "ONLINE", imageTag: `deploy-${id}` } as const;
const rollback = { projectId, tipo: "ROLLBACK", status: "ONLINE", rollbackTargetId: id } as const;

beforeAll(async () => {
  await db.user.create({ data: { id: userId, email: userId + "@example.test", passwordHash: "test" }, select: { id: true } });
  await db.project.createMany({ data: [projectId, other].map((key, i) => ({
    id: key, userId, nome: key, repositorio: "alice/app" + i, branch: "main", portaInterna: 3000, portaExterna: 4080 + i,
  })) });
  await db.deployment.createMany({ data: [build, rollback, rollback] });
});

afterAll(async () => {
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
});

it("a CHECK rejeita origem ausente ou incompatível com o tipo", async () => {
  for (const data of [
    { ...rollback, rollbackTargetId: null },
    { ...rollback, imageTag: "invalida" },
    { ...rollback, tipo: "DEPLOY" as const, imageTag: "outra" },
    { ...rollback, tipo: "DEPLOY" as const, rollbackTargetId: null },
  ]) {
    await expect(db.deployment.createMany({ data })).rejects.toThrow(/Deployment_tipo_imageTag_rollbackTargetId_check/);
  }
});

it("a referência exige o mesmo projeto", async () => {
  await expect(db.deployment.createMany({ data: { ...rollback, projectId: other } })).rejects.toMatchObject({ code: "P2003" });
});

it("recusa ordem duplicada e exclui etapas, rollbacks e build ao excluir projeto", async () => {
  const step = { deploymentId: id, ordem: 1, nome: "Build" };
  await db.deploymentStep.createMany({ data: step });
  await expect(db.deploymentStep.createMany({ data: step })).rejects.toMatchObject({ code: "P2002" });
  await db.project.delete({ where: { id: projectId }, select: { id: true } });
  expect(await db.deployment.count({ where: { projectId } })).toBe(0);
  expect(await db.deploymentStep.count({ where: { deploymentId: id } })).toBe(0);
});
