/*
  Warnings:

  - A unique constraint covering the columns `[id,projectId]` on the table `Deployment` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "DeploymentTrigger" AS ENUM ('PRIMEIRO_DEPLOY', 'DEPLOY_MANUAL', 'ROLLBACK');

-- CreateEnum
CREATE TYPE "DeploymentStepStatus" AS ENUM ('PENDENTE', 'EM_ANDAMENTO', 'SUCESSO', 'FALHA', 'NAO_EXECUTADA');

-- AlterTable
ALTER TABLE "Deployment" ADD COLUMN     "commitSha" TEXT,
ADD COLUMN     "ficouOnlineEm" TIMESTAMPTZ(3),
ADD COLUMN     "gatilho" "DeploymentTrigger",
ADD COLUMN     "rollbackTargetId" UUID,
ALTER COLUMN "imageTag" DROP NOT NULL;

-- CreateTable
CREATE TABLE "DeploymentStep" (
    "id" UUID NOT NULL,
    "deploymentId" UUID NOT NULL,
    "ordem" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,
    "status" "DeploymentStepStatus" NOT NULL DEFAULT 'PENDENTE',
    "startedAt" TIMESTAMPTZ(3),
    "finishedAt" TIMESTAMPTZ(3),
    "mensagemDeErro" TEXT,
    "trechoDoLog" TEXT,

    CONSTRAINT "DeploymentStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeploymentStep_deploymentId_ordem_key" ON "DeploymentStep"("deploymentId", "ordem");

-- CreateIndex
CREATE INDEX "Deployment_rollbackTargetId_idx" ON "Deployment"("rollbackTargetId");

-- CreateIndex
CREATE UNIQUE INDEX "Deployment_id_projectId_key" ON "Deployment"("id", "projectId");

-- AddForeignKey
ALTER TABLE "Deployment" ADD CONSTRAINT "Deployment_rollbackTargetId_projectId_fkey" FOREIGN KEY ("rollbackTargetId", "projectId") REFERENCES "Deployment"("id", "projectId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeploymentStep" ADD CONSTRAINT "DeploymentStep_deploymentId_fkey" FOREIGN KEY ("deploymentId") REFERENCES "Deployment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Enforce the source of the image for each deployment type.
ALTER TABLE "Deployment"
    ADD CONSTRAINT "Deployment_tipo_imageTag_rollbackTargetId_check"
    CHECK (
        ("tipo" = 'ROLLBACK'::"DeploymentType" AND "rollbackTargetId" IS NOT NULL AND "imageTag" IS NULL)
        OR
        ("tipo" <> 'ROLLBACK'::"DeploymentType" AND "rollbackTargetId" IS NULL AND "imageTag" IS NOT NULL)
    );

UPDATE "Deployment"
SET "ficouOnlineEm" = "finishedAt"
WHERE "status" = 'ONLINE'::"DeploymentStatus"
  AND "finishedAt" IS NOT NULL;
