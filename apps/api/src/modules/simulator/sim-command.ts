import { z } from 'zod';

export const SIM_ACTIONS = ['ball', 'pause', 'resume', 'reset', 'speed'] as const;

/** Body of POST /api/matches/:id/simulate. Empty body = bowl one ball now. */
export const SimulateBodySchema = z.preprocess(
  (v) => v ?? {},
  z
    .strictObject({
      action: z.enum(SIM_ACTIONS).default('ball'),
      speedMs: z.number().int().min(500).max(3000).optional(),
    })
    .refine((b) => b.action !== 'speed' || b.speedMs !== undefined, {
      message: 'speedMs (500-3000) is required for action "speed"',
      path: ['speedMs'],
    }),
);
export type SimulateBody = z.infer<typeof SimulateBodySchema>;

/** What travels over Redis from the API to the Worker (PATTERNS A13). */
export const SimCommandSchema = z.object({
  matchId: z.string(),
  action: z.enum(SIM_ACTIONS),
  speedMs: z.number().int().min(500).max(3000).optional(),
});
export type SimCommand = z.infer<typeof SimCommandSchema>;
