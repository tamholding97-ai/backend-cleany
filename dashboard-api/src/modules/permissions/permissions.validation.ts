import { z } from "zod";

export const saveMatrixBody = z.object({
  matrix: z.record(z.string(), z.array(z.string().max(100)).max(500)),
});

export type SaveMatrixBody = z.infer<typeof saveMatrixBody>;
