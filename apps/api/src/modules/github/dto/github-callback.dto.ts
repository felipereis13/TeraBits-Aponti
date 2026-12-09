import { z } from "zod";

const installationIdSchema = z.union([
  z.int().positive(),
  z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).pipe(z.int().positive()),
]);

export const githubCallbackSchema = z.strictObject({
  code: z.string().regex(/^[A-Za-z0-9_-]{1,512}$/),
  state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  installation_id: installationIdSchema.optional(),
});

export type GithubCallbackDto = z.infer<typeof githubCallbackSchema>;
