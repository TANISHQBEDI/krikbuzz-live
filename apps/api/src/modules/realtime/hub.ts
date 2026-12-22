import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import type { FanConnection } from './fan-connection.js';
import { type OutMsg, peek } from './out-msg.js';
import { RecentBalls } from './recent-balls.js';

/**
 * This instance's connected fans, grouped by match, plus a recent-balls cache per match.
 * Broadcast is a cheap loop: the JSON string is shared, each connection just queues it (PATTERNS A7).
 */
@Injectable()
export class Hub {
  private readonly log = new Logger(Hub.name);
  private readonly rooms = new Map<string, Set<FanConnection>>();
  private readonly recent = new Map<string, RecentBalls>();

  constructor(private readonly config: AppConfig) {}

  add(conn: FanConnection): void {
    let room = this.rooms.get(conn.matchId);
    if (!room) this.rooms.set(conn.matchId, (room = new Set()));
    room.add(conn);
  }

  remove(conn: FanConnection): void {
    const room = this.rooms.get(conn.matchId);
    room?.delete(conn);
    if (room?.size === 0) this.rooms.delete(conn.matchId);
  }

  /** Called for every message arriving from Redis. */
  broadcast(matchId: string, json: string): void {
    const { seq, commentary } = peek(json); // parsed once per message, not per socket
    const msg: OutMsg = seq === undefined ? { json } : { json, seq };
    if (seq !== undefined) this.recentFor(matchId).add({ json, seq });
    if (commentary) this.recentFor(matchId).setCommentary(commentary.ballSeq, commentary.text);

    const room = this.rooms.get(matchId);
    if (!room) return;
    for (const conn of room) {
      if (conn.ws.bufferedAmount > this.config.ws.maxBufferedBytes) {
        // Too far behind (slow network): drop this fan only. Their client reconnects with ?since= and replays.
        this.log.warn(`Dropping slow consumer on ${matchId} (${conn.ws.bufferedAmount} bytes queued)`);
        conn.ws.terminate();
        continue;
      }
      conn.deliver(msg);
    }
  }

  recentFor(matchId: string): RecentBalls {
    let r = this.recent.get(matchId);
    if (!r) this.recent.set(matchId, (r = new RecentBalls(this.config.ws.recentBalls)));
    return r;
  }

  /** The Redis backplane reconnected: messages may have been lost, so forget the cache and catch everyone up. */
  resyncAll(): void {
    for (const r of this.recent.values()) r.clear();
    for (const room of this.rooms.values()) for (const conn of room) conn.resync();
  }

  connections(): FanConnection[] {
    return [...this.rooms.values()].flatMap((room) => [...room]);
  }

  count(matchId?: string): number {
    if (matchId) return this.rooms.get(matchId)?.size ?? 0;
    let n = 0;
    for (const room of this.rooms.values()) n += room.size;
    return n;
  }
}
