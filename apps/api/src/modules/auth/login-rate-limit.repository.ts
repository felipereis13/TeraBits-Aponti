import type { PrismaClient } from "../../generated/prisma/client.js";

export class LoginRateLimitRepository {
  constructor(private readonly db: PrismaClient) {}

  async consume(ip: string): Promise<boolean> {
    const updated = await this.db.$executeRaw`
      INSERT INTO "LoginRateLimit" ("ip", "windowStartedAt", "attempts")
      VALUES (${ip}, statement_timestamp(), 1)
      ON CONFLICT ("ip") DO UPDATE SET
        "attempts" = CASE
          WHEN "LoginRateLimit"."windowStartedAt" <= EXCLUDED."windowStartedAt" - interval '60 seconds' THEN 1
          ELSE "LoginRateLimit"."attempts" + 1
        END,
        "windowStartedAt" = CASE
          WHEN "LoginRateLimit"."windowStartedAt" <= EXCLUDED."windowStartedAt" - interval '60 seconds'
            THEN EXCLUDED."windowStartedAt"
          ELSE "LoginRateLimit"."windowStartedAt"
        END
      WHERE "LoginRateLimit"."attempts" < 5
        OR "LoginRateLimit"."windowStartedAt" <= EXCLUDED."windowStartedAt" - interval '60 seconds'
    `;
    return updated === 1;
  }
}
