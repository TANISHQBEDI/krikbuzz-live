import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { z } from 'zod';
import type { FactSheet, InningsFacts } from '../../../domain/facts/fact-sheet.js';
import { checkGrounded } from '../../../domain/grounding.js';
import type { Ball } from '../../../generated/prisma/client.js';
import { EventPublisher } from '../../../infra/events/event-publisher.js';
import { parseJsonObject } from '../../../infra/llm/json-reply.js';
import { LLM_CLIENT, type LlmClient } from '../../../infra/llm/llm-client.js';
import { isUniqueViolation } from '../../../infra/prisma/prisma-errors.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { BALL_APPENDED } from '../../simulator/simulator.events.js';
import { MatchFactsService } from '../facts/match-facts.service.js';
import { ROSTER } from '../roster.js';

export interface InningsSummaryDraft {
  summary: string;
  highlights: [string, string, string];
  source: 'llm' | 'template';
}

const Reply = z.object({
  summary: z.string().min(10).max(400),
  highlights: z.array(z.string().min(3).max(140)).length(3),
});

const SYSTEM = `You write the end-of-innings wrap for a cricket match centre, using ONLY the JSON FACTS given.
Return JSON only: {"summary": "<2 sentences, max 60 words>", "highlights": ["<h1>", "<h2>", "<h3>"]}
Each highlight is one short sentence (max 20 words) about a different moment or performer.
Use only names and numbers that appear in FACTS; copy numbers exactly; never calculate or invent.`;

/**
 * G2: an AI innings summary with 3 highlights when an innings ends (Worker; observer of `ball.appended`).
 * Same guard as Ask (every number and player must be in the facts); if the model fails it, a deterministic summary
 * from the same facts is used. Stored once per innings (primary key), then published.
 */
@Injectable()
export class InningsSummaryService implements OnApplicationBootstrap {
  private readonly log = new Logger(InningsSummaryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly facts: MatchFactsService,
    private readonly publisher: EventPublisher,
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
  ) {}

  /** An innings that ended while the Worker was down still gets its summary. */
  async onApplicationBootstrap(): Promise<void> {
    const ended = await this.prisma.$queryRaw<Array<{ matchId: string; cycle: number; innings: number }>>`
      SELECT b.match_id AS "matchId", b.cycle, b.innings
      FROM balls b
      JOIN matches m ON m.id = b.match_id AND m.cycle = b.cycle
      LEFT JOIN innings_summaries s ON s.match_id = b.match_id AND s.cycle = b.cycle AND s.innings = b.innings
      WHERE b.innings_completed AND s.match_id IS NULL`;
    for (const key of ended) await this.summarize(key.matchId, key.cycle, key.innings);
  }

  @OnEvent(BALL_APPENDED, { async: true, promisify: true })
  async onBall(ball: Ball): Promise<void> {
    if (!ball.inningsCompleted) return;
    try {
      await this.summarize(ball.matchId, ball.cycle, ball.innings);
    } catch (e) {
      this.log.error(`Summary for innings ${ball.innings} failed: ${(e as Error).message}`);
    }
  }

  async summarize(matchId: string, cycle: number, innings: number): Promise<InningsSummaryDraft | null> {
    const exists = await this.prisma.inningsSummary.findUnique({
      where: { matchId_cycle_innings: { matchId, cycle, innings } },
    });
    if (exists) return null;

    const sheet = await this.facts.innings(matchId, cycle, innings);
    const draft = (await this.fromCache(sheet)) ?? (await this.fromLlm(sheet)) ?? fallbackSummary(sheet);
    try {
      await this.prisma.inningsSummary.create({
        data: { matchId, cycle, innings, summary: draft.summary, highlights: draft.highlights },
      });
    } catch (e) {
      if (isUniqueViolation(e)) return null; // someone else stored it first
      throw e;
    }
    await this.publisher.publish(matchId, {
      type: 'innings_summary',
      innings,
      summary: draft.summary,
      highlights: draft.highlights,
    });
    return draft;
  }

  /**
   * The demo loops through a few scripted matches, so the same innings comes round again and again. Its AI summary is
   * written once and reused (same table as commentary, PATTERNS A16): free LLM tiers allow ~100 requests a day.
   */
  private async fromCache(sheet: FactSheet): Promise<InningsSummaryDraft | null> {
    const hit = await this.prisma.commentaryCache.findUnique({ where: { key: summaryKey(sheet) } });
    if (!hit) return null;
    const parsed = Reply.safeParse(parseJsonObject(hit.text));
    if (!parsed.success) return null;
    const [a, b, c] = parsed.data.highlights;
    return { summary: parsed.data.summary, highlights: [a!, b!, c!], source: 'llm' };
  }

  private async fromLlm(sheet: FactSheet): Promise<InningsSummaryDraft | null> {
    try {
      const raw = await this.llm.complete({
        purpose: 'summary',
        model: 'smart',
        system: SYSTEM,
        user: `FACTS:\n${JSON.stringify(sheet)}`,
        maxTokens: 300,
        temperature: 0.4,
        json: true,
        timeoutMs: 15_000,
      });
      const parsed = Reply.safeParse(parseJsonObject(raw));
      if (!parsed.success) {
        this.log.warn('Summary reply had the wrong shape; using the fallback');
        return null;
      }
      for (const text of [parsed.data.summary, ...parsed.data.highlights]) {
        const verdict = checkGrounded(text, { facts: sheet, roster: ROSTER });
        if (!verdict.ok) {
          this.log.warn(`Rejected AI summary (${verdict.reason}); using the fallback`);
          return null;
        }
      }
      const [a, b, c] = parsed.data.highlights;
      await this.prisma.commentaryCache
        .create({ data: { key: summaryKey(sheet), text: JSON.stringify(parsed.data) } })
        .catch((e: unknown) => {
          if (!isUniqueViolation(e)) throw e;
        });
      return { summary: parsed.data.summary, highlights: [a!, b!, c!], source: 'llm' };
    } catch (e) {
      this.log.warn(`AI summary unavailable: ${(e as Error).message}`);
      return null;
    }
  }
}

/** Deterministic summary from the same facts: grounded by construction. */
export function fallbackSummary(sheet: FactSheet): InningsSummaryDraft {
  const inn = sheet.innings[0] as InningsFacts;
  const s = inn.score!;
  const leaders = sheet.leaders!;
  const top = [...inn.batting!].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const bowl = [...inn.bowling!].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bigOver = [...inn.overs!].sort((a, b) => b.runs - a.runs)[0];

  const chase = inn.chase;
  const summary = chase
    ? `${inn.battingTeam} finished on ${s.runs}/${s.wickets} in ${s.overs} overs chasing ${chase.target}. ${
        sheet.result ?? ''
      }`.trim()
    : `${inn.battingTeam} made ${s.runs}/${s.wickets} in ${s.overs} overs at ${s.runRate} an over. ${
        inn.bowlingTeam
      } need ${s.runs + 1} to win.`;

  const highlights: string[] = [];
  if (top) highlights.push(`${top.name} top-scored with ${top.runs} off ${top.balls} balls.`);
  if (bowl && bowl.wickets > 0) highlights.push(`${bowl.name} took ${bowl.wickets} for ${bowl.runs}.`);
  else if (bowl) highlights.push(`${bowl.name} conceded ${bowl.runs} in ${bowl.overs} overs.`);
  if (bigOver)
    highlights.push(
      `The biggest over was the ${ordinal(bigOver.over)}, from ${bigOver.bowler}: ${bigOver.runs} runs.`,
    );
  if (leaders.mostSixes && highlights.length < 3)
    highlights.push(`${leaders.mostSixes.names.join(' and ')} hit the most sixes.`);
  while (highlights.length < 3) highlights.push(`${inn.extras!.total} extras were conceded.`);
  return { summary, highlights: [highlights[0]!, highlights[1]!, highlights[2]!], source: 'template' };
}

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/** Cache key of an innings summary: its facts without `asOf`, which differs every time the script loops. */
export function summaryKey(sheet: FactSheet): string {
  return `summary:${createHash('sha256')
    .update(JSON.stringify({ ...sheet, asOf: null }))
    .digest('hex')}`;
}
