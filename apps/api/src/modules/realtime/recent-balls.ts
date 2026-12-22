import type { OutMsg } from './out-msg.js';

/**
 * Ring buffer of the most recent balls of one match, as seen live on this instance.
 * Lets reconnecting fans catch up from memory instead of Postgres (HLD §13: the reconnect storm).
 *
 * Invariant: the buffer is always a contiguous run of seqs. A gap (a message lost on the way) resets it, so it can
 * never serve a replay with a hole in it.
 */
export class RecentBalls {
  private items: OutMsg[] = [];

  constructor(private readonly capacity: number) {}

  add(msg: OutMsg & { seq: number }): void {
    if (this.capacity === 0) return;
    const last = this.lastSeq;
    if (last !== null && msg.seq <= last) return; // duplicate or old
    if (last !== null && msg.seq !== last + 1) this.items = []; // gap → start over
    this.items.push(msg);
    if (this.items.length > this.capacity) this.items.shift();
  }

  /**
   * Balls with seq > `since` (at most `limit`), or `null` when the buffer doesn't reach back far enough to answer
   * without a hole — then the caller must ask the database.
   */
  after(since: number, limit: number): OutMsg[] | null {
    const first = this.items[0]?.seq;
    if (first === undefined || since + 1 < first) return null;
    const start = since + 1 - first; // contiguous, so the index is arithmetic
    return this.items.slice(start, start + limit);
  }

  /**
   * Commentary arrives a moment after its ball: fold it into the stored ball so a fan replaying from memory gets the
   * same ball the database would give them.
   */
  setCommentary(ballSeq: number, text: string): void {
    const first = this.items[0]?.seq;
    if (first === undefined) return;
    const item = this.items[ballSeq - first];
    if (!item || item.seq !== ballSeq) return;
    const ball = JSON.parse(item.json) as { commentary?: string | null };
    ball.commentary = text;
    this.items[ballSeq - first] = { json: JSON.stringify(ball), seq: ballSeq };
  }

  get lastSeq(): number | null {
    return this.items.at(-1)?.seq ?? null;
  }

  clear(): void {
    this.items = [];
  }

  get size(): number {
    return this.items.length;
  }
}
