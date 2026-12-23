import { z } from 'zod';
import type { BallFacts } from '../../../domain/commentary/ball-facts.js';
import { checkCommentary } from '../../../domain/commentary/commentary-guard.js';
import { parseJsonObject } from '../../../infra/llm/json-reply.js';
import type { LlmClient } from '../../../infra/llm/llm-client.js';

const SYSTEM = `You are a lively TV cricket commentator. You get DELIVERIES: a JSON array of balls from one innings, in order.
Write ONE line (at most 20 words) for EACH delivery, using ONLY that delivery's own fields: no other players or
fielders, no numbers that are not in that delivery, no statistics, no history.
Describe exactly what happened (runs, extras, wicket). Call a six a six and a four a four; mention a wicket, catch or
dismissal only on a delivery that has one. Vary the wording from line to line.
Plain text in each line: no quotes, emojis, hashtags or line breaks.
Reply with JSON only: {"lines": [{"i": 0, "text": "..."}, ...]}: one entry per delivery, with that delivery's "i".`;

const Reply = z.object({
  lines: z.array(z.object({ i: z.number().int(), text: z.string() })),
});

/**
 * Many deliveries in one LLM call (PATTERNS A16). Each line still passes the same guard as a single live line
 * (`checkCommentary`: one line, this ball's numbers and players only, the right event). Returns one entry per input
 * delivery: the line, or null when the model left it out or the guard rejected it.
 */
export class BatchCommentator {
  constructor(
    private readonly llm: LlmClient,
    private readonly roster: readonly string[],
  ) {}

  async comment(deliveries: BallFacts[], timeoutMs = 60_000): Promise<Array<string | null>> {
    const raw = await this.llm.complete({
      purpose: 'commentary',
      model: 'fast',
      system: SYSTEM,
      user: `DELIVERIES:\n${JSON.stringify(deliveries.map((f, i) => ({ i, ...f })))}`,
      maxTokens: 100 + deliveries.length * 45,
      temperature: 0.8,
      json: true,
      timeoutMs,
    });
    const parsed = Reply.safeParse(parseJsonObject(raw));
    const out: Array<string | null> = deliveries.map(() => null);
    if (!parsed.success) return out;
    for (const { i, text } of parsed.data.lines) {
      const facts = deliveries[i];
      if (!facts || out[i] !== null) continue; // unknown index or a duplicate: first answer wins
      const line = text.trim().replace(/^["'“]+|["'”]+$/g, '');
      if (checkCommentary(line, facts, this.roster).ok) out[i] = line;
    }
    return out;
  }
}
