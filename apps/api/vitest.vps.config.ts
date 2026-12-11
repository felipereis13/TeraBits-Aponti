import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["test/*.vps.ts"], testTimeout: 90_000, hookTimeout: 120_000 },
});
