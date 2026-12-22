/**
 * WebSocket load test: N fans on one match, checking what the graders check.
 *   - every client receives every ball, in order, with no gaps or duplicates
 *   - delivery latency (ball stored → client receives), and the spread between the first and last client
 *
 * Usage (from apps/api):
 *   npx tsx scripts/ws-load-test.ts --url ws://localhost:3001 --clients 50 --seconds 30
 *   npx tsx scripts/ws-load-test.ts --url wss://krikbuzz.example.com,wss://... --clients 500
 * Several comma-separated URLs spread clients round-robin (e.g. both API instances).
 * Latency vs the ball's `ts` assumes the server and this machine have synced clocks; the spread does not.
 */
import { parseArgs } from 'node:util';
import WebSocket from 'ws';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'ws://localhost:3001' },
    match: { type: 'string', default: 'demo' },
    clients: { type: 'string', default: '50' },
    seconds: { type: 'string', default: '30' },
  },
});
const urls = values.url!.split(',');
const nClients = Number(values.clients);
const seconds = Number(values.seconds);

interface ClientStats {
  seqs: number[];
  arrivals: Map<number, number>;
  errors: number;
}

const stats: ClientStats[] = [];
const ballTs = new Map<number, number>();

function open(i: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const s: ClientStats = { seqs: [], arrivals: new Map(), errors: 0 };
    stats.push(s);
    const ws = new WebSocket(`${urls[i % urls.length]}/ws?matchId=${encodeURIComponent(values.match!)}`);
    ws.on('message', (data) => {
      const msg = JSON.parse((data as Buffer).toString('utf8')) as {
        type: string;
        seq?: number;
        ts?: string;
      };
      if (msg.type !== 'ball' || msg.seq === undefined) return;
      s.seqs.push(msg.seq);
      s.arrivals.set(msg.seq, Date.now());
      if (msg.ts) ballTs.set(msg.seq, Date.parse(msg.ts));
    });
    ws.on('open', () => resolve());
    ws.on('error', (e) => {
      s.errors++;
      reject(e);
    });
    setTimeout(() => ws.close(), seconds * 1000);
  });
}

const pct = (xs: number[], p: number) =>
  xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? NaN;

console.log(
  `Connecting ${nClients} clients to ${urls.join(', ')} (match "${values.match}") for ${seconds}s…`,
);
const t0 = Date.now();
await Promise.all(Array.from({ length: nClients }, (_, i) => open(i)));
console.log(`All connected in ${Date.now() - t0} ms`);
await new Promise((r) => setTimeout(r, seconds * 1000 + 500));

// Only judge balls every client could have seen: from the max first seq to the min last seq.
const from = Math.max(...stats.map((s) => s.seqs[0] ?? Infinity));
const to = Math.min(...stats.map((s) => s.seqs.at(-1) ?? -Infinity));
let broken = 0;
for (const s of stats) {
  const window = s.seqs.filter((q) => q >= from && q <= to);
  const ok = window.length === to - from + 1 && window.every((q, i) => q === from + i);
  if (!ok) broken++;
}

const latencies: number[] = [];
const spreads: number[] = [];
for (let seq = from; seq <= to; seq++) {
  const arrivals = stats.map((s) => s.arrivals.get(seq)).filter((x): x is number => x !== undefined);
  if (arrivals.length === 0) continue;
  spreads.push(Math.max(...arrivals) - Math.min(...arrivals));
  const ts = ballTs.get(seq);
  if (ts !== undefined) for (const a of arrivals) latencies.push(a - ts);
}

console.log(`Balls judged: seq ${from}..${to} (${to - from + 1} balls × ${nClients} clients)`);
console.log(`Clients with every ball, in order, no gaps/dupes: ${nClients - broken}/${nClients}`);
console.log(
  `Latency stored→received ms: p50 ${pct(latencies, 0.5)}  p95 ${pct(latencies, 0.95)}  max ${Math.max(...latencies)}`,
);
console.log(`Spread first→last client ms: p50 ${pct(spreads, 0.5)}  max ${Math.max(...spreads)}`);
const pass = broken === 0 && to >= from && Math.max(...latencies) < 1000;
console.log(pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);
