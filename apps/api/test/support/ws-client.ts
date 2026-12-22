import WebSocket from 'ws';
import type { ServerMessage } from '@krikbuzz/shared';
import { waitFor } from './wait.js';

/** Test WebSocket client that records every message with its arrival time. */
export class TestClient {
  readonly messages: Array<{ msg: ServerMessage; at: number }> = [];
  private constructor(readonly ws: WebSocket) {
    ws.on('message', (data) =>
      this.messages.push({
        msg: JSON.parse((data as Buffer).toString('utf8')) as ServerMessage,
        at: Date.now(),
      }),
    );
  }

  static async connect(baseUrl: string, query: string): Promise<TestClient> {
    const ws = new WebSocket(`${baseUrl}/ws?${query}`);
    const client = new TestClient(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    return client;
  }

  /** Resolves with the HTTP status the server rejected the upgrade with. */
  static rejectedStatus(baseUrl: string, pathAndQuery: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${baseUrl}${pathAndQuery}`);
      ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.once('open', () => reject(new Error('connection unexpectedly accepted')));
      ws.once('error', () => undefined);
    });
  }

  get ballSeqs(): number[] {
    return this.messages.flatMap(({ msg }) => (msg.type === 'ball' ? [msg.seq] : []));
  }

  async waitForSeq(seq: number, timeoutMs = 3_000): Promise<void> {
    await waitFor(() => this.ballSeqs.includes(seq), timeoutMs, 10);
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      if (this.ws.readyState === WebSocket.CLOSED) return resolve();
      this.ws.once('close', () => resolve());
      this.ws.close();
    });
  }
}

/** Asserts a strictly increasing run with no gaps. */
export function expectContiguous(seqs: number[], from: number, to: number): void {
  expect(seqs).toEqual(Array.from({ length: to - from + 1 }, (_, i) => from + i));
}
