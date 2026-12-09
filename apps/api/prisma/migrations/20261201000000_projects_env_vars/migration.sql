CREATE TYPE "ProjectType" AS ENUM ('AUTO', 'NODE', 'STATIC', 'JAVA', 'PYTHON', 'GO', 'PHP', 'RUBY', 'DOTNET');

CREATE TABLE "Project" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "repositorio" TEXT NOT NULL,
    "branch" TEXT NOT NULL,
    "tipo" "ProjectType" NOT NULL DEFAULT 'NODE',
    "portaInterna" INTEGER NOT NULL,
    "portaExterna" INTEGER NOT NULL,
    "pastaDeSaida" TEXT,
    "comandoDeInicio" TEXT,
    "pastaRaiz" TEXT,
    CONSTRAINT "Project_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Project_portaExterna_check" CHECK ("portaExterna" BETWEEN 4000 AND 4099),
    CONSTRAINT "Project_portaInterna_check" CHECK ("portaInterna" BETWEEN 1 AND 65535)
);

CREATE TABLE "EnvVar" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "valueEncrypted" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "authTag" BYTEA NOT NULL,
    CONSTRAINT "EnvVar_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Project_portaExterna_key" ON "Project"("portaExterna");
CREATE INDEX "Project_userId_idx" ON "Project"("userId");
CREATE UNIQUE INDEX "EnvVar_projectId_key_key" ON "EnvVar"("projectId", "key");

ALTER TABLE "Project" ADD CONSTRAINT "Project_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EnvVar" ADD CONSTRAINT "EnvVar_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
