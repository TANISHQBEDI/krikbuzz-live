import { z } from 'zod';

export const ASK_MAX_CHARS = 300;

export const AskSchema = z.strictObject({
  question: z
    .string()
    .trim()
    .min(1, 'question is empty')
    .max(ASK_MAX_CHARS, `question is longer than ${ASK_MAX_CHARS} characters`),
});
export type AskDto = z.infer<typeof AskSchema>;
