import type { WebSocket } from 'ws';
import { FanConnection } from './fan-connection.js';
import type { BallSource, OutMsg } from './out-msg.js';

const msg = (seq: number): OutMsg & { seq: number } => ({ seq, json: JSON.stringify({ type: 'ball', seq }) });

class FakeSocket {
  readonly OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  sent: string[] = [];
  send(json: string) {
    this.sent.push(json);
  }
  close() {
    this.readyState = 3;
  }
  get seqs(): number[] {
    return this.sent
      .map((j) => JSON.parse(j) as { seq?: number })
      .flatMap((m) => (m.seq === undefined ? [] : [m.seq]));
  }
}

/** In-memory "database" of balls 1..head, with a hook to inject live messages in the middle of a replay. */
class FakeSource implements BallSource {
  calls = 0;
  onQuery: (() => void) | undefined;
  constructor(public head: number) {}
  async ballsAfter(_m: string, since: number, limit: number): Promise<OutMsg[]> {
    this.calls++;
    await Promise.resolve();
    this.onQuery?.();
    const out: OutMsg[] = [];
    for (let s = since + 1; s <= this.head && out.length < limit; s++) out.push(msg(s));
    return out;
  }
  async headSeq(): Promise<number> {
    return this.head;
  }
}

const opts = { replayLimit: 1000, pageSize: 500, highWaterBytes: 1e9 };
const flush = () => new Promise((r) => setTimeout(r, 0));

function connect(since: number | null, source: FakeSource, o = opts) {
  const ws = new FakeSocket();
  const conn = new FanConnection(ws as unknown as WebSocket, 'm', since, source, o);
  return { ws, conn };
}

describe('FanConnection: replay then live, in order, no duplicates', () => {
  it('sends the greeting first, then every ball after `since`', async () => {
    const { ws, conn } = connect(5, new FakeSource(10));
    await conn.start('{"type":"match_state"}');
    expect(JSON.parse(ws.sent[0]!).type).toBe('match_state');
    expect(ws.seqs).toEqual([6, 7, 8, 9, 10]);
  });

  it('live balls that arrive DURING the replay wait their turn (no loss, no reordering)', async () => {
    const source = new FakeSource(10);
    const { ws, conn } = connect(5, source);
    source.onQuery = () => {
      // Published while we were reading the database: overlaps (9, 10) and newer (11, 12).
      source.onQuery = undefined;
      [9, 10, 11, 12].forEach((s) => conn.deliver(msg(s)));
    };
    await conn.start();
    await flush();
    expect(ws.seqs).toEqual([6, 7, 8, 9, 10, 11, 12]);
  });

  it('live balls delivered before start() are queued behind the replay', async () => {
    const { ws, conn } = connect(0, new FakeSource(3));
    conn.deliver(msg(4));
    conn.deliver(msg(3)); // overlap with the stored balls
    await conn.start();
    await flush();
    expect(ws.seqs).toEqual([1, 2, 3, 4]);
  });

  it('a gap in the live stream is back-filled from the source before continuing', async () => {
    const source = new FakeSource(10);
    const { ws, conn } = connect(8, source);
    await conn.start();
    source.head = 14; // 11..13 were stored but their pub/sub messages were lost
    conn.deliver(msg(14));
    await flush();
    await flush();
    expect(ws.seqs).toEqual([9, 10, 11, 12, 13, 14]);
  });

  it('without `since` it is live-only, but still dedupes and fills gaps after the first ball', async () => {
    const source = new FakeSource(50);
    const { ws, conn } = connect(null, source);
    await conn.start();
    expect(ws.seqs).toEqual([]);
    expect(source.calls).toBe(0);
    conn.deliver(msg(48));
    conn.deliver(msg(48));
    conn.deliver(msg(50)); // 49 missing → fetched
    await flush();
    await flush();
    expect(ws.seqs).toEqual([48, 49, 50]);
  });

  it('pages through long replays', async () => {
    const source = new FakeSource(1200);
    const { ws, conn } = connect(0, source, { ...opts, replayLimit: 5000, pageSize: 500 });
    await conn.start();
    expect(ws.seqs).toHaveLength(1200);
    expect(ws.seqs.at(-1)).toBe(1200);
    expect(source.calls).toBe(3);
  });

  it('caps the WebSocket replay at replayLimit (older history is for REST)', async () => {
    const { ws, conn } = connect(0, new FakeSource(10_000), { ...opts, replayLimit: 100 });
    await conn.start();
    expect(ws.seqs[0]).toBe(9_901);
    expect(ws.seqs).toHaveLength(100);
  });

  it('non-ball messages pass through in arrival order', async () => {
    const { ws, conn } = connect(1, new FakeSource(2));
    await conn.start();
    conn.deliver({ json: '{"type":"commentary","ballSeq":2,"text":"x"}' });
    conn.deliver(msg(3));
    await flush();
    expect(ws.sent.map((j) => JSON.parse(j).type)).toEqual(['ball', 'commentary', 'ball']);
  });
});
