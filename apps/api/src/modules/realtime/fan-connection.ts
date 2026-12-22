import type { WebSocket } from 'ws';
import type { BallSource, OutMsg } from './out-msg.js';

export interface FanConnectionOptions {
  /** Max balls replayed on connect; deeper history is for REST `GET /balls?since=`. */
  replayLimit: number;
  /** Balls fetched per replay page. */
  pageSize: number;
  /** Pause replay while more than this many bytes are queued on the socket. */
  highWaterBytes: number;
}

type Item = { kind: 'msg'; msg: OutMsg } | { kind: 'resync' };

/**
 * One fan's socket (PATTERNS A5 Subscribe-then-Replay).
 *
 * Everything this socket sends goes through ONE serial queue: the initial replay, live messages and gap back-fills.
 * That's what guarantees "every missed ball, in order, before live ones" and no duplicates:
 *   1. The hub registers the connection BEFORE replay starts, so live messages queue up instead of being lost.
 *   2. The pump first replays balls after `since` (memory or DB), then drains the queue.
 *   3. A ball with seq ≤ lastSentSeq is dropped (overlap); a ball with seq > lastSentSeq + 1 triggers a back-fill.
 */
export class FanConnection {
  /** Heartbeat flag: set false on ping, true on pong. */
  alive = true;
  /** Starts with a catch-up: replay always runs before any live message. */
  private readonly queue: Item[] = [{ kind: 'resync' }];
  private pumping = false;
  private started = false;
  private lastSentSeq: number | null;

  constructor(
    readonly ws: WebSocket,
    readonly matchId: string,
    since: number | null,
    private readonly source: BallSource,
    private readonly opts: FanConnectionOptions,
  ) {
    // No `since` = live only: start tracking order from the first live ball.
    this.lastSentSeq = since;
  }

  get lastSeq(): number | null {
    return this.lastSentSeq;
  }

  /** Starts the connection: optional greeting (e.g. match_state), then replay, then live. */
  start(greeting?: string): Promise<void> {
    if (greeting) this.write(greeting);
    this.started = true;
    return this.pump();
  }

  /** Live message from the hub. Never blocks: it's queued and the pump sends it in order. */
  deliver(msg: OutMsg): void {
    this.queue.push({ kind: 'msg', msg });
    if (this.started && !this.pumping) void this.pump();
  }

  /** Catch up from the source (e.g. after the Redis backplane reconnected and may have dropped messages). */
  resync(): void {
    this.queue.push({ kind: 'resync' });
    if (this.started && !this.pumping) void this.pump();
  }

  private get open(): boolean {
    return this.ws.readyState === this.ws.OPEN;
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length > 0 && this.open) {
        const item = this.queue.shift()!;
        if (item.kind === 'resync') {
          await this.catchUp(Number.POSITIVE_INFINITY, true);
          continue;
        }
        const { msg } = item;
        if (msg.seq !== undefined && this.lastSentSeq !== null && msg.seq > this.lastSentSeq + 1) {
          await this.catchUp(msg.seq - 1, false); // a ball went missing on the way: fetch it first
        }
        this.send(msg);
      }
    } catch {
      // DB/Redis failure mid-replay: close so the client reconnects and retries from its last seq.
      this.ws.close(1011, 'replay failed');
    } finally {
      this.pumping = false;
    }
  }

  /** Sends every stored ball in (lastSentSeq, upTo], page by page, respecting socket backpressure. */
  private async catchUp(upTo: number, capToLimit: boolean): Promise<void> {
    if (this.lastSentSeq === null) return; // live-only connection
    if (capToLimit) {
      const head = await this.source.headSeq(this.matchId);
      if (head - this.lastSentSeq > this.opts.replayLimit) this.lastSentSeq = head - this.opts.replayLimit;
    }
    for (;;) {
      const page = await this.source.ballsAfter(this.matchId, this.lastSentSeq ?? 0, this.opts.pageSize);
      for (const m of page) {
        if (m.seq !== undefined && m.seq > upTo) return;
        this.send(m);
      }
      if (page.length < this.opts.pageSize || !this.open) return;
      await this.waitForDrain();
    }
  }

  private send(msg: OutMsg): void {
    if (msg.seq !== undefined) {
      if (this.lastSentSeq !== null && msg.seq <= this.lastSentSeq) return; // already sent
      this.lastSentSeq = msg.seq;
    }
    this.write(msg.json);
  }

  private write(json: string): void {
    if (this.open) this.ws.send(json);
  }

  private async waitForDrain(): Promise<void> {
    while (this.open && this.ws.bufferedAmount > this.opts.highWaterBytes) {
      await new Promise((r) => setTimeout(r, 20));
    }
  }
}
