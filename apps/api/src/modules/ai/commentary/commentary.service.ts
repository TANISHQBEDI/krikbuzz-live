import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ballFacts } from '../../../domain/commentary/ball-facts.js';
import { templateCommentary } from '../../../domain/commentary/template.js';
import type { Ball } from '../../../generated/prisma/client.js';
import { AppConfig } from '../../../config/app-config.js';
import { EventPublisher } from '../../../infra/events/event-publisher.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { BALL_APPENDED } from '../../simulator/simulator.events.js';
import type { Commentary, Commentator } from './commentator.js';

export const COMMENTATOR = Symbol('COMMENTATOR');

/** Below this much time left before the line goes stale, don't even try the LLM. */
const MIN_LLM_WINDOW_MS = 800;
const MAX_LLM_TIMEOUT_MS = 4_000;
const CONCURRENCY = 2;

/**
 * One line of commentary per ball, without ever slowing the feed (spec M6a; PATTERNS A6 producer/consumer).
 *
 * The simulator publishes the ball first, then emits `ball.appended`; this observer only queues it. Lines are
 * produced by the Commentator chain and sent as a separate `commentary` message (keyed by `ballSeq`) and stored on the
 * ball, so REST and reconnect replays include it.
 *
 * In-process queue, not BullMQ: a line older than COMMENTARY_STALE_MS is worthless, so persisting jobs across a
 * restart buys nothing; on boot, balls left without commentary just get the template (HLD decision 13).
 */
@Injectable()
export class CommentaryService implements OnApplicationBootstrap {
  private readonly log = new Logger(CommentaryService.name);
  private readonly queue: Ball[] = [];
  private running = 0;
  private idle: Array<() => void> = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly publisher: EventPublisher,
    private readonly config: AppConfig,
    @Inject(COMMENTATOR) private readonly commentator: Commentator,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const missing = await this.prisma.ball.findMany({
      where: { commentary: null },
      orderBy: { id: 'desc' },
      take: 200,
    });
    for (const ball of missing.reverse()) {
      await this.save(ball, { text: templateCommentary(ballFacts(ball)), source: 'template' });
    }
    if (missing.length) this.log.warn(`Filled commentary for ${missing.length} ball(s) left without it`);
  }

  @OnEvent(BALL_APPENDED)
  onBall(ball: Ball): void {
    this.queue.push(ball);
    this.pump();
  }

  /** Resolves once every queued ball has its commentary (tests, shutdown). */
  drained(): Promise<void> {
    if (this.running === 0 && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idle.push(resolve));
  }

  private pump(): void {
    while (this.running < CONCURRENCY && this.queue.length) {
      const ball = this.queue.shift()!;
      this.running++;
      this.process(ball)
        .catch((e: Error) => this.log.error(`Commentary for seq ${ball.seq} failed: ${e.message}`))
        .finally(() => {
          this.running--;
          this.pump();
          if (this.running === 0 && this.queue.length === 0) this.idle.splice(0).forEach((r) => r());
        });
    }
  }

  async process(ball: Ball): Promise<Commentary> {
    const facts = ballFacts(ball);
    const left = this.config.llm.commentaryStaleMs - (Date.now() - ball.createdAt.getTime());
    const line =
      left < MIN_LLM_WINDOW_MS
        ? { text: templateCommentary(facts), source: 'template' as const }
        : await this.commentator.comment(facts, { timeoutMs: Math.min(left - 300, MAX_LLM_TIMEOUT_MS) });
    await this.save(ball, line);
    return line;
  }

  private async save(ball: Ball, line: Commentary): Promise<void> {
    // Only the first line for a ball wins: a retry or the boot catch-up can't overwrite or double-publish.
    const { count } = await this.prisma.ball.updateMany({
      where: { id: ball.id, commentary: null },
      data: { commentary: line.text },
    });
    if (count === 1) {
      await this.publisher.publish(ball.matchId, { type: 'commentary', ballSeq: ball.seq, text: line.text });
    }
  }
}
