import baseConfig from "../web/eslint.config.js";

export default [
  ...baseConfig,
  {
    files: ["src/**/*.controller.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{ name: "@prisma/client", message: "Use o repository para acessar o Prisma." }],
        patterns: [{
          group: ["@prisma/client/**", "**/generated/prisma", "**/generated/prisma/**"],
          message: "Use o repository para acessar o Prisma.",
        }],
      }],
    },
  },
  {
    files: ["src/**/*.service.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{ name: "express", message: "Trate HTTP no controller ou no middleware." }],
        patterns: [{
          group: ["express/**"],
          message: "Trate HTTP no controller ou no middleware.",
        }],
      }],
    },
  },
];
