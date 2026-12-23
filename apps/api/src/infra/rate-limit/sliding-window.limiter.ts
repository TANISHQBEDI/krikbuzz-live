import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';

/**
 * Atomic sliding-window log in a Redis sorted set (PATTERNS A9).
 * Members are request timestamps; entries older than the window are dropped; a request is allowed if fewer than
 * `limit` remain. Rejected attempts are not recorded. Returns how long until the oldest entry leaves the window.
 */
const SCRIPT = `
local key, now, window, limit, member = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3]), ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
if redis.call('ZCARD', key) >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  return {0, tonumber(oldest[2]) + window - now}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, 0}`;

export interface RateDecision {
  allowed: boolean;
  /** When not allowed: milliseconds until a slot frees up. */
  retryAfterMs: number;
  /** When allowed: the slot taken, for `release` (an attempt that turned out not to count). */
  slot?: string;
}

@Injectable()
export class SlidingWindowLimiter {
  constructor(private readonly redis: RedisService) {}

  /** Shared by every API instance: the window lives in Redis, not in process memory. */
  async tryAcquire(key: string, limit: number, windowMs: number): Promise<RateDecision> {
    const slot = randomUUID();
    const [allowed, retryAfterMs] = (await this.redis.eval(
      SCRIPT,
      1,
      `rl:${key}`,
      Date.now(),
      windowMs,
      limit,
      slot,
    )) as [number, number];
    return allowed === 1
      ? { allowed: true, retryAfterMs: 0, slot }
      : { allowed: false, retryAfterMs: Math.max(0, retryAfterMs) };
  }

  /** Gives a slot back, e.g. for a chat message that moderation blocked (it was never posted). */
  async release(key: string, slot: string): Promise<void> {
    await this.redis.zrem(`rl:${key}`, slot);
  }
}
