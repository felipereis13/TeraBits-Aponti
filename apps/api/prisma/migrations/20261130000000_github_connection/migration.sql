CREATE TABLE "GithubConnection" (
    "userId" UUID NOT NULL,
    "installationId" BIGINT NOT NULL,
    "accountLogin" TEXT NOT NULL,
    CONSTRAINT "GithubConnection_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "GithubState" (
    "userId" UUID NOT NULL,
    "stateHash" TEXT NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "GithubState_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "GithubConnection" ADD CONSTRAINT "GithubConnection_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GithubState" ADD CONSTRAINT "GithubState_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
