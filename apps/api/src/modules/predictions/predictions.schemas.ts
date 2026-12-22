import { BUCKETS } from '@krikbuzz/shared';
import { z } from 'zod';

/** POST /api/matches/:id/predictions — the over's upper bound depends on the match, so the service checks it. */
export const CreatePredictionSchema = z.strictObject({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(0),
  bucket: z.enum(BUCKETS as readonly ['0-5', '6-10', '11+']),
});
export type CreatePredictionDto = z.infer<typeof CreatePredictionSchema>;
