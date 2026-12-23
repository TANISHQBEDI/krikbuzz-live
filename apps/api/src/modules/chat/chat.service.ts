import { Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { ChatMessageEvent } from '@krikbuzz/shared';
import { RateLimitedException } from '../../common/rate-limited.exception.js';
import { AppConfig } from '../../config/app-config.js';
import { EventPublisher } from '../../infra/events/event-publisher.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { SlidingWindowLimiter } from '../../infra/rate-limit/sliding-window.limiter.js';
import type { ChatMessage, User } from '../../generated/prisma/client.js';
import { ModerationPipeline } from '../ai/moderation/moderation.pipeline.js';
import type { ChatHistoryQuery } from './chat.schemas.js';

@Injectable()
export class ChatService {
  private readonly log = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: SlidingWindowLimiter,
    private readonly moderation: ModerationPipeline,
    private readonly publisher: EventPublisher,
    private readonly config: AppConfig,
  ) {}

  /**
   * HLD §8.4: rate limits → moderation → store → publish.
   * The spec's limit (5 messages / 10 s) counts messages that were posted: a slot is taken first (so concurrent
   * requests can't overshoot) and given back if moderation blocks the message. Moderation attempts have their own,
   * looser cap (2× the chat limit), so a spammer still can't use blocked messages to burn the LLM quota.
   */
  async post(userId: string, matchId: string, text: string): Promise<ChatMessageEvent> {
    await this.requireMatch(matchId);

    const { limit, windowMs } = this.config.chat;
    const tooFast = (retryAfterMs: number) =>
      new RateLimitedException(
        retryAfterMs,
        `You can send ${limit} messages every ${windowMs / 1000} seconds.`,
      );

    const attempts = await this.limiter.tryAcquire(`chatmod:${matchId}:${userId}`, limit * 2, windowMs);
    if (!attempts.allowed) throw tooFast(attempts.retryAfterMs);

    const key = `chat:${matchId}:${userId}`;
    const rate = await this.limiter.tryAcquire(key, limit, windowMs);
    if (!rate.allowed) throw tooFast(rate.retryAfterMs);

    const verdict = await this.moderation.check(text);
    if (!verdict.allowed) {
      await this.limiter.release(key, rate.slot!);
      this.log.log(`Blocked chat from ${userId} by ${verdict.by} (${verdict.reason})`); // never log the text itself
      throw new UnprocessableEntityException({
        error: 'blocked_by_moderation',
        message: 'This message was blocked because it looks abusive. Keep it about the cricket.',
      });
    }

    const saved = await this.prisma.chatMessage.create({
      data: { matchId, userId, text },
      include: { user: { select: { name: true } } },
    });
    const event = toEvent(saved);
    await this.publisher.publish(matchId, event); // every API instance fans it out to its sockets
    return event;
  }

  /** Newest first. */
  async history(matchId: string, q: ChatHistoryQuery): Promise<{ messages: ChatMessageEvent[] }> {
    await this.requireMatch(matchId);
    const rows = await this.prisma.chatMessage.findMany({
      where: { matchId, ...(q.before ? { id: { lt: q.before } } : {}) },
      orderBy: { id: 'desc' },
      take: q.limit,
      include: { user: { select: { name: true } } },
    });
    return { messages: rows.map(toEvent) };
  }

  private async requireMatch(matchId: string): Promise<void> {
    const found = await this.prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!found)
      throw new NotFoundException({ error: 'match_not_found', message: `No match with id "${matchId}".` });
  }
}

function toEvent(m: ChatMessage & { user: Pick<User, 'name'> }): ChatMessageEvent {
  return { type: 'chat', id: m.id, user: m.user.name, text: m.text, at: m.createdAt.toISOString() };
}
