import { z } from "zod";
import { projectParamsSchema } from "../../projects/dto/project.dto.js";

export const upsertEnvVarSchema = z.strictObject({
  key: z.string().max(128, "A chave deve ter até 128 caracteres.").regex(
    /^[A-Za-z_][A-Za-z0-9_]*(?![\s\S])/,
    "A chave deve começar com letra ou sublinhado e conter apenas letras, números e sublinhados.",
  ).refine((key) => key !== "PORT" && key !== "SERVER_PORT", "PORT e SERVER_PORT são injetadas pelo Terabits no deploy."),
  value: z.string().refine(
    (value) => Buffer.byteLength(value, "utf8") <= 2048,
    "O valor deve ter até 2.048 bytes em UTF-8.",
  ).refine((value) => !/[\r\n\u0085\u2028\u2029]/.test(value), "O valor deve ocupar uma única linha."),
});

export type UpsertEnvVarDto = z.infer<typeof upsertEnvVarSchema>;
export const envVarParamsSchema = projectParamsSchema.extend({ envVarId: z.uuid() });
