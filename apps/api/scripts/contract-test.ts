/**
 * Black-box contract test: checks the spec's "Required contract" and core rules against a RUNNING deployment, the way
 * the graders' tests will (HTTP + WebSocket only, no access to the code or the database).
 *
 * Usage (from the repo root):
 *   npm run contract                                   # http://localhost:3001
 *   npm run contract -- --url https://krikbuzz.example.com
 * Admin checks use ADMIN_EMAIL / ADMIN_PASSWORD from the environment (or the repo's .env); without them the
 * "simulate as admin" check is skipped. It signs up two throwaway fans ("Contract Bot"), makes one prediction and
 * sends a few chat messages on the demo match. Exit code 1 if any check fails.
 */
import { parseArgs } from 'node:util';

try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url).pathname); // never overrides real env vars
} catch {
  /* no .env: fine */
}

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3001' },
    match: { type: 'string', default: 'demo' },
  },
});
const BASE = values.url!.replace(/\/+$/, '');
const API = `${BASE}/api`;
const WS = `${BASE.replace(/^http/, 'ws')}/ws`;
const MATCH = values.match!;

let failed = 0;
let passed = 0;
function check(ok: boolean, what: string, detail = ''): void {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? `  (${detail})` : ''}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Res {
  status: number;
  body: any; // oxlint-disable-line no-explicit-any -- black-box: we inspect whatever comes back
  headers: Headers;
}
async function call(method: string, path: string, body?: unknown, token?: string): Promise<Res> {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
}

interface Ball {
  type: string;
  seq: number;
  innings: number;
  over: number;
  runs: number;
  extras: number;
  isLegal: boolean;
  wicket: unknown;
  score: { runs: number; wickets: number; overs: string; runRate: number };
  overCompleted?: boolean;
}

/** Collects WebSocket messages for `ms`. */
function listen(query: string, ms: number): Promise<Array<Record<string, unknown>>> {
  return new Promise((resolve, reject) => {
    const msgs: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`${WS}?${query}`);
    ws.onmessage = (e) => msgs.push(JSON.parse(String(e.data)) as Record<string, unknown>);
    ws.onerror = () => reject(new Error(`WebSocket error on ${WS}?${query}`));
    setTimeout(() => {
      ws.close();
      resolve(msgs);
    }, ms);
  });
}

async function main(): Promise<void> {
  console.log(`Contract test against ${BASE} (match "${MATCH}")\n`);

  // --- health
  let r = await call('GET', '/health');
  check(
    r.status === 200 && JSON.stringify(r.body) === '{"status":"ok"}',
    'GET /api/health → {"status":"ok"}',
  );

  // --- auth (M1)
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `contract-${stamp}@example.com`;
  r = await call('POST', '/auth/signup', { email, password: 'contract-pass-1', name: 'Contract Bot' });
  check(
    r.status === 201 && typeof r.body?.token === 'string' && r.body?.user?.email === email,
    'signup {email,password,name} → { token, user }',
    `status ${r.status}`,
  );
  check(r.body?.user?.role === 'fan', 'a new user is a fan');
  check(!/hash|password/i.test(JSON.stringify(r.body)), 'no password or hash in the response');
  const fan: string = r.body?.token;
  check(
    (await call('POST', '/auth/signup', { email, password: 'contract-pass-1', name: 'X' })).status === 409,
    'duplicate email → 409',
  );
  r = await call('POST', '/auth/login', { email, password: 'contract-pass-1' });
  check(
    r.status === 200 && typeof r.body?.token === 'string' && !!r.body?.user,
    'login {email,password} → { token, user }',
  );
  check(
    (await call('POST', '/auth/login', { email, password: 'wrong-pass-1' })).status === 401,
    'wrong password → 401',
  );
  check(
    (await call('GET', '/auth/me', undefined, 'forged.token.value')).status === 401,
    'forged bearer token → 401',
  );

  // --- matches + balls (M2)
  r = await call('GET', '/matches');
  check(
    r.status === 200 &&
      Array.isArray(r.body?.matches) &&
      r.body.matches.some((m: { id: string }) => m.id === MATCH),
    `GET /api/matches lists "${MATCH}"`,
  );
  const detail = (await call('GET', `/matches/${MATCH}`)).body as {
    lastSeq: number;
    nextOver: { innings: number; over: number };
    lastBall: Ball | null;
  };
  const since = Math.max(0, detail.lastSeq - 30);
  r = await call('GET', `/matches/${MATCH}/balls?since=${since}`);
  const recent = (r.body?.balls ?? []) as Ball[];
  check(
    r.status === 200 &&
      recent.length >= Math.min(30, detail.lastSeq) &&
      recent.every((b, i) => b.seq === since + 1 + i && b.type === 'ball'),
    'GET balls?since=N → { balls } with every seq > N, ascending, no gaps, type "ball"',
    `${recent.length} balls`,
  );
  check((await call('GET', '/matches/no-such-match/balls?since=0')).status === 404, 'unknown match → 404');

  const s0 = detail.lastSeq;
  await sleep(6500);
  const s1 = (await call('GET', `/matches/${MATCH}`)).body.lastSeq as number;
  check(s1 - s0 >= 2, 'the demo match is live: at least one ball every 3 s', `${s1 - s0} balls in 6.5 s`);

  const all = ((await call('GET', `/matches/${MATCH}/balls?since=0`)).body.balls ?? []) as Ball[];
  const last = all.at(-1)!;
  const inn: Ball[] = [];
  for (let i = all.length - 1; i >= 0 && all[i]!.innings === last.innings; i--) inn.unshift(all[i]!);
  const runs = inn.reduce((n, b) => n + b.runs + b.extras, 0);
  const wkts = inn.filter((b) => b.wicket).length;
  const legal = inn.filter((b) => b.isLegal).length;
  const overs = `${Math.floor(legal / 6)}.${legal % 6}`;
  check(
    last.score.runs === runs && last.score.wickets === wkts && last.score.overs === overs,
    'scoreboard = recount of the balls (overs count legal balls only)',
    `${last.score.runs}/${last.score.wickets} (${last.score.overs}) vs ${runs}/${wkts} (${overs})`,
  );
  check(legal === 0 || Math.abs(last.score.runRate - runs / (legal / 6)) < 0.01, 'run rate = runs / overs');
  r = await call('GET', `/matches/${MATCH}/scorecard`);
  const card = r.body;
  const cardInn = card?.innings?.find((i: { innings: number }) => i.innings === last.innings);
  check(
    r.status === 200 && cardInn?.score?.runs >= runs,
    'GET scorecard: batting/bowling cards',
    `${cardInn?.batting?.length ?? 0} batters`,
  );

  // --- realtime + reconnect replay (M3)
  const from = Math.max(0, (await call('GET', `/matches/${MATCH}`)).body.lastSeq - 10);
  const msgs = await listen(`matchId=${MATCH}&since=${from}`, 6000);
  const seqs = msgs.filter((m) => m.type === 'ball').map((m) => m.seq as number);
  check(
    seqs[0] === from + 1 &&
      seqs.every((s, i) => Number.isInteger(s) && (i === 0 || s === seqs[i - 1]! + 1)) &&
      seqs.length >= 11,
    'WS ?since=N: missed balls replayed in order, then live; integer seq, +1 each',
    `${seqs.length} balls from ${seqs[0]}`,
  );

  // --- predictions (M4)
  const next = (await call('GET', `/matches/${MATCH}`)).body as typeof detail;
  check(
    (await call('POST', `/matches/${MATCH}/predictions`, { ...next.nextOver, bucket: '6-10' })).status ===
      401,
    'prediction without a token → 401',
  );
  r = await call('POST', `/matches/${MATCH}/predictions`, { ...next.nextOver, bucket: '6-10' }, fan);
  check(
    r.status === 201,
    `predict the next over ${JSON.stringify(next.nextOver)} → 201`,
    `status ${r.status}`,
  );
  check(
    (await call('POST', `/matches/${MATCH}/predictions`, { ...next.nextOver, bucket: '0-5' }, fan)).status ===
      409,
    'a second prediction for the same over → 409',
  );
  check(
    (await call('POST', `/matches/${MATCH}/predictions`, { ...next.nextOver, bucket: '12+' }, fan)).status ===
      400,
    'an invalid bucket → 400',
  );
  const lb = next.lastBall;
  if (lb && !lb.overCompleted) {
    r = await call(
      'POST',
      `/matches/${MATCH}/predictions`,
      { innings: lb.innings, over: lb.over, bucket: '11+' },
      fan,
    );
    check(r.status === 409, 'the over in progress is locked → 409', r.body?.error);
  }
  r = await call('GET', `/matches/${MATCH}/leaderboard`);
  check(r.status === 200 && Array.isArray(r.body?.leaderboard), 'GET leaderboard → { leaderboard: [...] }');

  // --- chat (M5)
  const chatter = (
    await call('POST', '/auth/signup', {
      email: `contract-chat-${stamp}@example.com`,
      password: 'contract-pass-1',
      name: 'Contract Bot',
    })
  ).body.token as string;
  const live = listen(`matchId=${MATCH}`, 12_000);
  await sleep(500);
  r = await call('POST', `/matches/${MATCH}/chat`, { text: 'you bastard' }, chatter);
  check(r.status === 422, 'abusive chat → 422', `status ${r.status}`);
  // All 6 at once: sent one by one, slow moderation (an LLM call each) can stretch them past the 10 s window, and
  // then the 6th is rightly allowed. Concurrent sends also prove slots are taken atomically (no overshoot).
  const codes = (
    await Promise.all(
      [1, 2, 3, 4, 5, 6].map(
        async (i) =>
          (await call('POST', `/matches/${MATCH}/chat`, { text: `contract check ${stamp} #${i}` }, chatter))
            .status,
      ),
    )
  ).sort((a, b) => a - b);
  check(
    codes.filter((c) => c === 201).length === 5 && codes.filter((c) => c === 429).length === 1,
    'chat: 5 messages per 10 s, the 6th → 429',
    codes.join(','),
  );
  check(
    (await call('POST', `/matches/${MATCH}/chat`, { text: 'hi' })).status === 401,
    'chat without a token → 401',
  );
  const chatMsgs = (await live).filter((m) => m.type === 'chat' && String(m.text).includes(stamp));
  check(chatMsgs.length === 5, 'chat is delivered to fans over the WebSocket', `${chatMsgs.length}/5`);

  // --- ask (M6b)
  r = await call('POST', `/matches/${MATCH}/ask`, { question: 'Who is the top scorer?' });
  check(
    r.status === 200 && typeof r.body?.answer === 'string' && r.body?.refused === false,
    'ask "who is the top scorer?" → { answer }',
    String(r.body?.answer).slice(0, 80),
  );
  r = await call('POST', `/matches/${MATCH}/ask`, { question: 'Who will win the World Cup next year?' }, fan);
  check(r.status === 200 && r.body?.refused === true, 'ask what the data cannot answer → refusal');

  // --- admin (M1)
  check(
    (await call('POST', `/matches/${MATCH}/simulate`, {})).status === 401,
    'simulate without a token → 401',
  );
  check(
    (await call('POST', `/matches/${MATCH}/simulate`, {}, fan)).status === 403,
    'simulate as a fan → 403',
  );
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const admin = (
      await call('POST', '/auth/login', {
        email: process.env.ADMIN_EMAIL,
        password: process.env.ADMIN_PASSWORD,
      })
    ).body?.token as string;
    r = await call('POST', `/matches/${MATCH}/simulate`, {}, admin);
    check(r.status >= 200 && r.status < 300, 'simulate as admin → 2xx', `status ${r.status}`);
  } else console.log('SKIP  simulate as admin (set ADMIN_EMAIL / ADMIN_PASSWORD)');

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

await main();
