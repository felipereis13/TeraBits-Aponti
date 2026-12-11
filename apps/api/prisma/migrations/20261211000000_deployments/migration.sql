CREATE TYPE "DeploymentType" AS ENUM ('DEPLOY', 'ROLLBACK');

CREATE TYPE "DeploymentStatus" AS ENUM ('QUEUED', 'BUILDING', 'DEPLOYING', 'ONLINE', 'FAILED');

CREATE TABLE "Deployment" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "tipo" "DeploymentType" NOT NULL,
    "status" "DeploymentStatus" NOT NULL DEFAULT 'QUEUED',
    "imageTag" TEXT NOT NULL,
    "runId" BIGINT,
    "motivoDaFalha" TEXT,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "dispatchStartedAt" TIMESTAMPTZ(3),
    "deployStartedAt" TIMESTAMPTZ(3),
    CONSTRAINT "Deployment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Deployment_imageTag_key" ON "Deployment"("imageTag");
CREATE UNIQUE INDEX "Deployment_runId_key" ON "Deployment"("runId");
CREATE UNIQUE INDEX "Deployment_one_active_per_project" ON "Deployment"("projectId")
    WHERE (status = ANY (ARRAY['QUEUED'::"DeploymentStatus", 'BUILDING'::"DeploymentStatus", 'DEPLOYING'::"DeploymentStatus"]));
CREATE INDEX "Deployment_projectId_startedAt_idx" ON "Deployment"("projectId", "startedAt");
CREATE INDEX "Deployment_status_startedAt_idx" ON "Deployment"("status", "startedAt");

ALTER TABLE "Deployment" ADD CONSTRAINT "Deployment_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
