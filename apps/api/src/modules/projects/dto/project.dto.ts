import { z } from "zod";
import { branchesParamsSchema } from "../../github/dto/branches-params.dto.js";
import { projectTypes } from "../project-types.js";

const relativePath = z.string().max(240).regex(
  /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*(?![\s\S])/,
  "Use um caminho relativo com letras, números, ponto, sublinhado, hífen e barras.",
);
const startCommand = z.string().max(256).refine((value) => {
  const [program, ...args] = value.split(" ");
  const plainToken = /^[A-Za-z0-9_.-][A-Za-z0-9_./-]*(?::[A-Za-z0-9_.-][A-Za-z0-9_./-]*)?(?![\s\S])/;
  const safeToken = (token: string) => plainToken.test(token) && !token.split(/[/:]/).includes("..");
  if (!safeToken(program)) return false;

  let expansions = 0;
  return args.every((arg) => {
    if (arg.endsWith("=$PORT") || arg.endsWith(":$PORT")) {
      expansions++;
      return expansions === 1 && safeToken(arg.slice(0, -6));
    }
    const tokens = arg.split("=");
    return tokens.length <= 2 && tokens.every(safeToken);
  });
}, "Use um comando simples sem sintaxe de shell. $PORT só pode aparecer uma vez, no fim de um argumento após = ou :.");

const fields = z.strictObject({
  nome: z.string().trim().min(1).max(100),
  repositorio: z.string().max(140).refine((value) => {
    const [owner, repo, extra] = value.split("/");
    return extra === undefined && branchesParamsSchema.safeParse({ owner, repo }).success;
  }, "Informe o repositório no formato proprietário/nome."),
  branch: z.string().min(1).max(255).regex(/^[^-\s][^\s]*(?![\s\S])/, "Informe uma branch válida."),
  tipo: z.enum(projectTypes),
  portaInterna: z.int().min(1).max(65535),
  pastaDeSaida: relativePath.nullable().optional(),
  comandoDeInicio: startCommand.nullable().optional(),
  pastaRaiz: relativePath.nullable().optional(),
});

export const createProjectSchema = fields.extend({ tipo: fields.shape.tipo.default("NODE") });
export type CreateProjectDto = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = fields.partial().refine((input) => Object.keys(input).length > 0, {
  message: "Informe pelo menos um campo para atualizar.",
});
export type UpdateProjectDto = z.infer<typeof updateProjectSchema>;

export const projectParamsSchema = z.object({ projectId: z.uuid().transform((id) => id.toLowerCase()) });
