import { z } from 'zod';

export const CHAT_MAX_CHARS = 280;

/** Control characters except newline (\n). Matching them is the point, hence the lint exception. */
// oxlint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0009\u000B-\u001F\u007F]/g;

/** Trimmed; control characters (except newline) removed so a message can't break the UI or logs. */
export const PostChatSchema = z.strictObject({
  text: z
    .string()
    .transform((s) => s.replace(CONTROL_CHARS, '').trim())
    .pipe(
      z
        .string()
        .min(1, 'text is empty')
        .max(CHAT_MAX_CHARS, `text is longer than ${CHAT_MAX_CHARS} characters`),
    ),
});
export type PostChatDto = z.infer<typeof PostChatSchema>;

/** GET /api/matches/:id/chat?before=<id>&limit= — newest first page, then older pages with `before`. */
export const ChatHistoryQuerySchema = z.object({
  before: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ChatHistoryQuery = z.infer<typeof ChatHistoryQuerySchema>;
