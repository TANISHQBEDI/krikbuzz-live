import { Injectable } from '@nestjs/common';
import { toBallMessage } from '../feed/ball.mapper.js';
import { BallRepository } from '../feed/ball.repository.js';
import { Hub } from './hub.js';
import type { BallSource, OutMsg } from './out-msg.js';

/** Missed balls come from this instance's memory when possible, otherwise from Postgres. */
@Injectable()
export class ReplaySource implements BallSource {
  constructor(
    private readonly hub: Hub,
    private readonly balls: BallRepository,
  ) {}

  async ballsAfter(matchId: string, since: number, limit: number): Promise<OutMsg[]> {
    const cached = this.hub.recentFor(matchId).after(since, limit);
    if (cached) return cached;
    const rows = await this.balls.after(matchId, since, limit);
    return rows.map((row) => ({ seq: row.seq, json: JSON.stringify(toBallMessage(row)) }));
  }

  async headSeq(matchId: string): Promise<number> {
    const last = await this.balls.last(matchId);
    return last?.seq ?? 0;
  }
}
