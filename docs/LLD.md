# Krikbuzz Live — Low-Level Design (LLD)

> Status: draft v1 · Builds on [HLD.md](./HLD.md) · Every pattern referenced as **[B#]** / **[A#]** is explained with
> code in [PATTERNS.md](./PATTERNS.md).

Contents: 1. Code layout · 2. Configuration · 3. Data model (Prisma) · 4. Domain layer · 5. Simulator ·
6. Feed · 7. Realtime · 8. Predictions · 9. Chat · 10. AI · 11. Auth · 12. Errors · 13. Web client · 14. Test plan

---

## 1. Code layout

```
apps/api/src/
  main.ts                         API entrypoint (HTTP + /ws)
  worker.ts                       Worker entrypoint (no HTTP)
  api.module.ts · worker.module.ts
  app.setup.ts                    global prefix /api, CORS, error filter (shared with e2e tests)
  config/      app-config.ts      zod-validated env → AppConfig (also the DI token)   [B10 Options]
               load-env.ts        loads the repo-root .env in local dev
  domain/                         pure TS, no Nest/Prisma imports → unit-tested in isolation
    ball.ts  scoreboard.ts  buckets.ts  over.ts  rng.ts
  infra/
    prisma/  prisma.service.ts (extends PrismaClient, pg adapter)   redis/  redis.service.ts (extends ioredis)
    llm/  llm-client.ts  openai-compatible.client.ts  fake.client.ts  json-reply.ts  llm.module.ts     [B2 Strategy, B3 Adapter]
  modules/
    auth/        auth.controller.ts  auth.service.ts  jwt-auth.guard.ts  roles.guard.ts  roles.decorator.ts
    feed/        matches.controller.ts  feed.service.ts  ball.repository.ts  feed-writer.ts
    realtime/    ws.gateway.ts  hub.ts  fan-connection.ts  redis-subscriber.ts  event-publisher.ts
    simulator/   simulator.service.ts  match-engine.ts  states/*.ts  outcome.strategy.ts  ball.factory.ts
                 simulate.controller.ts
    predictions/ predictions.controller.ts  predictions.service.ts  over-scorer.ts  leaderboard.service.ts
    chat/        chat.controller.ts  chat.service.ts  rate-limiter.ts
    ai/          commentary/*.ts  ask/*.ts  moderation/*.ts  summary/*.ts
  modules/health/                 GET /api/health (contract), GET /api/health/ready (db + redis)
  common/        http-exception.filter.ts  current-user.decorator.ts  errors.ts
  generated/prisma/               Prisma client (generated, git-ignored)
packages/shared/src/
  messages.ts   BallMessage, CommentaryMessage, ... (the WS contract as TS types)
  dto.ts        request/response shapes shared with the web app
```

**Dependency rule:** `domain/` imports nothing; `modules/` import `domain/` and `infra/`; modules only use other
modules through their exported providers. Controllers are thin: validate → call service → map result.

---

## 2. Configuration [B10]

All env vars are parsed once at boot with zod. A bad value crashes on startup instead of failing later in production.

| Var | Default | Used by |
|---|---|---|
| `DATABASE_URL`, `REDIS_URL` | – | infra |
| `JWT_SECRET` (≥ 32 chars), `JWT_TTL` | –, `12h` | auth |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | – | admin seeding |
| `OVERS_PER_INNINGS` | `5` | simulator, predictions |
| `BALL_INTERVAL_MS` | `2500` (max 3000) | simulator |
| `SIM_SCRIPT_COUNT` | `5` | simulator seeds |
| `LLM_PROVIDER` | `fake` (`openai-compatible` for real calls) | llm |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_FAST`, `LLM_MODEL_SMART`, `LLM_JSON_MODE` | –, –, –, = fast, `true` | llm (fast: commentary/moderation, smart: ask/summary) |
| `LLM_EXTRA_BODY` | – | JSON object merged into every request (provider-specific, e.g. `{"reasoning":{"effort":"none"}}` on OpenRouter) |
| `LLM_COMMENTARY_PER_MIN`, `LLM_COMMENTARY_PER_DAY` | `20`, `0` (no cap) | commentary token bucket + daily cap (UTC day, Worker memory) |
| `COMMENTARY_WARMUP`, `COMMENTARY_WARMUP_GAP_MS` | `true`, `60000` | batch commentary warm-up at Worker boot |
| `COMMENTARY_STALE_MS`, `ASK_LIMIT_PER_MIN` | `5000`, `5` | commentary staleness, Ask rate limit (LLM questions only) |
| `TRUST_PROXY` | `0` | reverse-proxy hops in front of the API (Caddy = 1), so per-IP limits see the fan's IP |
| `LLM_COMMENTARY_PER_MIN` | `20` | commentary budget |
| `CHAT_LIMIT`, `CHAT_WINDOW_MS` | `5`, `10000` | chat |
| `WEB_ORIGIN` | – | CORS |

Provider and model names are config, not code: free-tier model lists change, so pick current ones from the provider.

---

## 3. Data model (Prisma)

Tables use snake_case via `@@map`/`@map` so raw SQL reads naturally. Excerpt with every model and constraint:

```prisma
enum Role        { fan admin }
enum MatchStatus { live paused completed }
enum ExtraType   { wide noball bye legbye }
enum Bucket      { B0_5 @map("0-5")  B6_10 @map("6-10")  B11_PLUS @map("11+") }

model User {
  id           String   @id @default(uuid()) @db.Uuid
  email        String   @unique                     // stored lower-cased
  name         String
  passwordHash String   @map("password_hash")
  role         Role     @default(fan)
  createdAt    DateTime @default(now()) @map("created_at")
  @@map("users")
}

model Match {
  id              String      @id                   // "demo"
  name            String
  teamA           String      @map("team_a")
  teamB           String      @map("team_b")
  oversPerInnings Int         @map("overs_per_innings")
  cycle           Int         @default(1)           // increments each loop
  innings         Int         @default(1)
  status          MatchStatus @default(live)
  lastSeq         Int         @default(0) @map("last_seq")
  @@map("matches")
}

model Ball {
  id          Int        @id @default(autoincrement())
  matchId     String     @map("match_id")
  seq         Int
  cycle       Int
  innings     Int
  over        Int                                    // 0-based
  ballInOver  Int        @map("ball_in_over")        // 1..6, number of the legal ball this delivery belongs to
  battingTeam String     @map("batting_team")
  batter      String
  nonStriker  String     @map("non_striker")
  bowler      String
  runsBat     Int        @map("runs_bat")
  extras      Int
  extraType   ExtraType? @map("extra_type")
  wicketKind  String?    @map("wicket_kind")
  playerOut   String?    @map("player_out")
  scoreAfter  Json       @map("score_after")         // { runs, wickets, overs, runRate, target? }
  overCompleted    Boolean @default(false) @map("over_completed")     // 6th legal ball of the over
  inningsCompleted Boolean @default(false) @map("innings_completed")
  matchCompleted   Boolean @default(false) @map("match_completed")
  commentary  String?
  createdAt   DateTime   @default(now()) @map("created_at")
  @@unique([matchId, seq])                           // ordering guarantee
  @@index([matchId, cycle, innings, over])           // over lock check, fact sheet
  @@map("balls")
}

model Prediction {
  id        Int      @id @default(autoincrement())
  userId    String   @db.Uuid @map("user_id")
  matchId   String   @map("match_id")
  cycle     Int
  innings   Int
  over      Int
  bucket    Bucket
  points    Int?                                     // null until the over is scored
  createdAt DateTime @default(now()) @map("created_at")
  @@unique([userId, matchId, cycle, innings, over])  // one per fan per over   [A8]
  @@index([matchId, cycle, innings, over])
  @@map("predictions")
}

model OverResult {
  matchId  String   @map("match_id")
  cycle    Int
  innings  Int
  over     Int
  runs     Int
  bucket   Bucket
  scoredAt DateTime @default(now()) @map("scored_at")
  @@id([matchId, cycle, innings, over])              // scored exactly once     [A8]
  @@map("over_results")
}

model ChatMessage {
  id        Int      @id @default(autoincrement())
  matchId   String   @map("match_id")
  userId    String   @db.Uuid @map("user_id")
  text      String   @db.VarChar(280)
  createdAt DateTime @default(now()) @map("created_at")
  @@index([matchId, id])
  @@map("chat_messages")
}

model CommentaryCache {
  key  String @id                                    // sha256(ball facts)      [A10]
  text String
  @@map("commentary_cache")
}

model InningsSummary {
  matchId    String @map("match_id")
  cycle      Int
  innings    Int
  summary    String
  highlights Json                                    // string[3]
  @@id([matchId, cycle, innings])
  @@map("innings_summaries")
}
```

(Relations are omitted above for brevity; `Ball`, `Prediction`, `ChatMessage` have FKs to `Match`/`User`.)

**Seed:** the seed script and the Worker (on boot) upsert match `demo` (`India` vs `Australia`). Squads in
`domain/simulator/squads.ts` use **fictional player names**: the simulator invents performances and must not attach
made-up numbers to real people. The admin user is seeded by the API from env. Signup never creates admins.

---

## 4. Domain layer (`domain/`)

Pure functions and types. Everything cricket-specific lives here, so it's tested without a DB.

```ts
// ball.ts
export interface BallFacts {
  innings: number; over: number; ballInOver: number;
  batter: string; bowler: string;
  runsBat: number; extras: number; extraType: ExtraType | null;
  wicket: { kind: WicketKind; playerOut: string } | null;
}
export const isLegal = (b: Pick<BallFacts, 'extraType'>) => b.extraType !== 'wide' && b.extraType !== 'noball';
export const totalRuns = (b: BallFacts) => b.runsBat + b.extras;

// scoreboard.ts                                                       [A3]
export interface ScoreSnapshot { runs: number; wickets: number; legalBalls: number; target?: number }
export const apply = (s: ScoreSnapshot, b: BallFacts): ScoreSnapshot => ({ ... });
export const oversText = (s: ScoreSnapshot) => `${Math.floor(s.legalBalls / 6)}.${s.legalBalls % 6}`;
export const runRate = (s: ScoreSnapshot) => ...;

// buckets.ts
export type Bucket = '0-5' | '6-10' | '11+';
export const BUCKETS: Bucket[] = ['0-5', '6-10', '11+'];
export const bucketFor = (runs: number): Bucket => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');
export const pointsFor = (predicted: Bucket, actual: Bucket): 0 | 3 | 10 => {
  const d = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  return d === 0 ? 10 : d === 1 ? 3 : 0;
};

// over.ts
export const isOverComplete = (legalBallsInOver: number) => legalBallsInOver === 6;

// rng.ts — deterministic, restart-safe randomness
export function rngFor(scriptSeed: number, deliveryNo: number): () => number { /* mulberry32(hash(seed, n)) */ }
```

`rngFor(seed, deliveryNo)` gives each delivery its own random stream. After a Worker restart, the engine rebuilds
its state from the stored balls and continues with exactly the same outcomes, so seeded scripts (and the commentary
cache) stay valid.

---

## 5. Simulator module (Worker only)

```mermaid
classDiagram
    class SimulatorService {
      -engine: MatchEngine
      -timer
      +onModuleInit() rebuild + start loop
      +enqueue(cmd: SimCommand)
      -tick()
    }
    class MatchEngine {
      -state: MatchState
      -ctx: EngineContext
      +next(): BallDraft
      +transitionTo(s: MatchState)
    }
    class MatchState {
      <<interface>>
      +bowl(ctx): BallDraft
    }
    class InningsInProgress
    class InningsBreak
    class MatchOver
    class OutcomeStrategy {
      <<interface>>
      +pick(rng, ctx): Outcome
    }
    class WeightedOutcomeStrategy
    class BallFactory {
      +create(outcome, ctx): BallDraft
    }
    class FeedWriter {
      +append(matchId, draft): StoredBall
    }
    SimulatorService --> MatchEngine
    SimulatorService --> FeedWriter
    MatchEngine --> MatchState
    MatchState <|.. InningsInProgress
    MatchState <|.. InningsBreak
    MatchState <|.. MatchOver
    InningsInProgress --> OutcomeStrategy
    InningsInProgress --> BallFactory
    OutcomeStrategy <|.. WeightedOutcomeStrategy
```

### 5.1 `MatchEngine` — State pattern [B5]

`EngineContext` holds: `cycle, innings, battingTeam, bowlingTeam, striker, nonStriker, bowler, nextBatterIdx,
over, legalBallsInOver, score: ScoreSnapshot, target?, deliveryNo, scriptSeed`.

| State | `bowl()` does | Transition |
|---|---|---|
| `InningsInProgress` | picks an outcome, builds the ball, updates batters/bowler/score | → `InningsBreak` when overs done, 10 wickets, or target reached; → `MatchOver` after innings 2 |
| `InningsBreak` | starts innings 2 (swap teams, set target), bowls its first ball immediately | → `InningsInProgress` |
| `MatchOver` | bumps `cycle`, picks `scriptSeed = cycle % SIM_SCRIPT_COUNT`, resets, bowls first ball | → `InningsInProgress` |

Every state returns a ball on every tick, so the 3-second rule holds through innings and match changes. The engine
emits flags with each draft: `overCompleted`, `inningsCompleted`, `matchCompleted`.

Cricket rules handled: odd runs swap strike; end of over swaps strike and changes bowler (no bowler bowls consecutive
overs, max `ceil(overs/5)` overs each); wide/no-ball don't advance `legalBallsInOver`; a wicket brings the next batter.
Simplifications: no free hits, run-outs only on legal balls, all wickets credited to the "next batter in".

### 5.2 `OutcomeStrategy` — Strategy [B2]

`WeightedOutcomeStrategy` draws from a weight table: dot 34, 1 run 30, 2 runs 8, 3 runs 1, four 10, six 5, wicket 5,
wide 4, no-ball 1, leg-bye 2. A `DeathOversStrategy` variant (more sixes and wickets in the last over) can be swapped in
without touching the engine.

### 5.3 `BallFactory` — Factory [B6]

Turns an `Outcome` (`{ kind: 'wide', runs: 0 }`, `{ kind: 'wicket', how: 'bowled' }`, …) into a valid `BallDraft`.
It is the only place that knows invariants like "a wide is 1 extra + any runs run, credited as extras, not legal",
"a no-ball is 1 extra + bat runs, not legal", "bowled can't happen on a wide".

### 5.4 `SimulatorService` loop

```
onModuleInit:
  match = load('demo'); balls = load balls of current cycle
  engine = MatchEngine.rebuild(match, balls)            // replay log → context  [A3]
  scheduleNext()

tick():
  cmd = commands.shift()                                // pause / resume / reset / speed / ball
  draft = engine.next()
  stored = await feedWriter.append('demo', draft)       // tx: seq++ + insert   [A2]
  await publisher.publishBall(stored)                   // critical path, awaited, BEFORE side effects
  eventBus.emit('ball.appended', stored)                // side effects          [B8 Observer]
  scheduleNext()                                        // setTimeout(tick, intervalMs)
```

- `ball` command: live → bowl now and reschedule; paused → bowl exactly one ball (step through the match).
- A failed tick (e.g. DB blip) calls `restore()`, so the engine and the stored log never disagree.
- Restart: `restore()` counts the current cycle's balls, replays them with `MatchEngine.resume()`, and checks the last
  replayed delivery equals the stored one; if not (e.g. `OVERS_PER_INNINGS` changed), it starts a new cycle.
- `pause` auto-resumes after 60 s so the "always live" demo can't be left paused.
- Recursive `setTimeout` (not `setInterval`) so a slow DB write never causes two overlapping ticks.

### 5.5 `ball.appended` listeners (Observer) [B8]

| Listener | Action |
|---|---|
| `CommentaryEnqueuer` | `commentaryQueue.add({ matchId, seq })`, not awaited [A6] |
| `OverScorer` | if `overCompleted` (or innings ended mid-over): score predictions (§8.3) |
| `SummaryEnqueuer` | if `inningsCompleted`: `summaryQueue.add({ matchId, cycle, innings })` |

Publishing to fans is deliberately **not** a listener: it's the critical path, so it's awaited explicitly first.

---

## 6. Feed module

| Class | Responsibility |
|---|---|
| `BallRepository` [B9] | `after(matchId, seq, limit?)`, `ofOver(...)`, `ofInnings(...)`, `get(matchId, seq)`. Only class that queries `balls`. |
| `FeedWriter` | seq allocation + insert in one transaction (PATTERNS A2). Worker only. |
| `FeedService` | match list/detail with current snapshot; `ballsAfter`; maps rows → `BallMessage`. |
| `MatchesController` | `GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/balls?since=`. |

`GET /balls?since=` returns every ball with `seq > since`, ascending. `since` defaults to 0; must be a non-negative
integer (else 400). Unknown match → 404. Optional `limit` (max 5000) protects the server; without it the endpoint
returns everything, as the contract requires.

---

## 7. Realtime module (API only)

```mermaid
classDiagram
    class WsGateway {
      +onModuleInit() attach ws.Server to Nest HTTP server, path /ws
      -onConnection(ws, req)
      -heartbeat() every 25s
    }
    class Hub {
      -rooms: Map~string, Set~FanConnection~~
      +add(matchId, conn)
      +remove(matchId, conn)
      +broadcast(matchId, json, seq?)
      +size(matchId)
    }
    class FanConnection {
      -lastSentSeq
      -queue: Item[]
      -pumping
      +start(greeting)
      +deliver(msg)
      +resync()
    }
    class RecentBalls {
      +add(msg)
      +after(since, limit)
    }
    class ReplaySource {
      +ballsAfter(matchId, since, limit)
    }
    class RedisSubscriber {
      +onModuleInit() psubscribe match:*
    }
    class EventPublisher {
      +publishBall(ball)
      +publish(matchId, msg)
    }
    WsGateway --> Hub
    WsGateway --> FanConnection
    RedisSubscriber --> Hub
    Hub o-- FanConnection
    Hub o-- RecentBalls
    FanConnection --> ReplaySource
    ReplaySource --> RecentBalls
```

- **`WsGateway`.** `new WebSocketServer({ noServer: true, perMessageDeflate: false })`, attached to Nest's HTTP
  server's `upgrade` event for path `/ws`. Validates before accepting: `matchId` required (400), `since` optional
  non-negative integer (400), match must exist (404); rejections are plain HTTP responses. On accept: create a
  `FanConnection`, `hub.add` (live messages start queuing), then `conn.start(match_state)` [A5].
- **`FanConnection`.** One serial queue per socket holding the initial replay, live messages and gap back-fills.
  Drops `seq ≤ lastSentSeq`; back-fills when `seq > lastSentSeq + 1`. Replay pages 500 balls at a time and pauses while
  `bufferedAmount` is above half the limit. Replay depth capped at `WS_REPLAY_LIMIT`.
- **`ReplaySource`.** `ballsAfter(matchId, since, limit)`: the hub's `RecentBalls` ring buffer first [A14], Postgres
  otherwise.
- **Heartbeat.** Every 25 s: sockets that didn't answer the last ping are `terminate()`d; others get `ping()`.
- **`Hub.broadcast`.** Parses `seq` once per message, adds balls to the ring buffer, then loops over the room: sockets
  over `WS_MAX_BUFFERED_BYTES` are terminated (the client reconnects and replays) [A7], others get `conn.deliver`.
- **`RedisSubscriber`.** Dedicated ioredis connection, `psubscribe('match:*')` → `hub.broadcast` [A4]. On a Redis
  *re*connect: `hub.resyncAll()` clears the ring buffers and makes every connection catch up from the DB.
- **`EventPublisher`.** Used by the Worker (balls, commentary, over results, summaries) and the API (chat). Publishes
  `JSON.stringify(msg)` to `match:{id}`.
- **Message types** live in `packages/shared/messages.ts` as a discriminated union on `type`, so the web client's
  `switch (msg.type)` is type-checked.

Graceful shutdown (`onApplicationShutdown`): stop accepting, close every socket with `1012`, so clients reconnect to
the other instance and replay.

---

## 8. Predictions module

| Class | Responsibility |
|---|---|
| `PredictionsController` | `POST /api/matches/:id/predictions` (auth), `GET /api/matches/:id/leaderboard` (public), `GET /api/matches/:id/predictions/me` (auth) |
| `PredictionsService` | validation + lock check + insert |
| `OverScorer` | Worker: score one over idempotently; catch up missed overs on boot |
| `LeaderboardService` | top N + caller's rank |

### 8.1 Request schema

```ts
export const CreatePredictionSchema = z.strictObject({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(0),               // upper bound checked against OVERS_PER_INNINGS in the service
  bucket: z.enum(['0-5', '6-10', '11+']),
});
```

### 8.2 Place a prediction (one transaction)

```
1. SELECT cycle, innings, overs_per_innings FROM matches WHERE id = $id FOR SHARE
      -- conflicts with the Worker's UPDATE matches SET last_seq = ... (taken for every ball):
      -- "prediction accepted" and "first ball of the over stored" can never interleave
2. over >= overs_per_innings → 400 validation_failed
3. if the last ball completed the match, predictions belong to the NEXT loop: cycle + 1, current innings 1
4. 409 over_locked if dto.innings < current innings, or any delivery (wides included) of (cycle, innings, over) exists
5. INSERT prediction  → unique violation → 409 already_predicted                         [A8]
6. 201 { id, matchId, cycle, innings, over, bucket, points: null, createdAt }
```

Predictions for innings 2 are allowed during innings 1. Fans may predict several future overs (one each).
`GET /api/matches/:id/predictions/me` returns the fan's predictions, total points and rank.

### 8.3 Score an over (Worker, one transaction)

Trigger: `OverScorer` observes `ball.appended` and acts when `overCompleted || inningsCompleted` [B8].

```
1. runs  = SUM(runs_bat + extras) of balls in (match, cycle, innings, over)
2. INSERT over_results (..., runs, bucketFor(runs))   -- PK conflict → already scored → stop      [A8]
3. for each bucket b: UPDATE predictions SET points = pointsFor(b, actual) WHERE over = ... AND bucket = b
   (pointsFor lives in domain/buckets.ts: one definition of the rule, unit-tested)
4. after commit: publish over_result + leaderboard (top 10)
```

Overs that end early (all out / target chased mid-over) are scored with the runs so far. On Worker boot, any
completed over without an `over_results` row (a crash between storing the ball and scoring) is scored then.

### 8.4 Leaderboard

```sql
SELECT u.id, u.name, SUM(p.points) AS points, RANK() OVER (ORDER BY SUM(p.points) DESC) AS rank
FROM predictions p JOIN users u ON u.id = p.user_id
WHERE p.match_id = $1 AND p.points IS NOT NULL
GROUP BY u.id, u.name ORDER BY points DESC, u.name LIMIT 20;
```

Ties share a rank. At 100k fans this moves to a Redis sorted set (`ZINCRBY` when scoring).

---

## 9. Chat module

```
POST /api/matches/:id/chat { text }
  @Auth()                                           no/invalid token → 401
  → ValidationPipe: control chars stripped, trimmed, 1..280 chars, no extra fields → else 400
  → match exists                                    → else 404
  → SlidingWindowLimiter.tryAcquire(`chatmod:${matchId}:${userId}`, 10, 10 s)   moderation attempts (2× limit)
  → SlidingWindowLimiter.tryAcquire(`chat:${matchId}:${userId}`, 5, 10 s)
                                                    false → 429 { error: 'rate_limited' } + Retry-After (s)   [A9]
  → ModerationPipeline.check(text)                  blocked → release the chat slot (it was never posted),
                                                    422 { error: 'blocked_by_moderation' }
                                                    (the log records who and which moderator, never the text)
  → insert ChatMessage
  → publisher.publish(matchId, { type: 'chat', id, user: name, text, at })   → every API instance → every fan
  → 201 { type: 'chat', id, user, text, at }
GET /api/matches/:id/chat?before=<id>&limit=50 → { messages: [...] }   (public, newest first, limit 1..100)
```

### 9.1 Moderation — Chain of Responsibility [B4]

```ts
interface Moderator { check(text: string): Promise<Verdict | null> }   // null = "not my call, pass it on"

ModerationPipeline([
  new BlocklistModerator(),          // normalizes (case, l33t, accents, stretched + spaced-out letters), whole-word match;
                                     // 5+ letter terms also searched in the letters-only text; English + Hinglish list
  new LlmModerator(llm),             // fast model → {"abusive": bool, "category": ...}, JSON mode, temp 0, 1.5 s timeout;
                                     // message wrapped in <<< >>> as data; banter about play is explicitly allowed
])                                   // end of chain → allow
```

LLM errors/timeouts return `null` → message allowed (fail-open on availability; the blocklist still ran). Documented
trade-off: an outage lets through subtle abuse, never obvious slurs.

---

## 10. AI module

### 10.1 `LlmClient` — Strategy + Adapter [B2, B3]

```ts
export interface LlmRequest {
  system: string; user: string;
  model: 'fast' | 'smart';
  maxTokens: number; temperature: number;
  json?: boolean; timeoutMs?: number;
}
export interface LlmClient { complete(req: LlmRequest): Promise<string> }

// llm.module.ts
{ provide: LLM_CLIENT,
  inject: [AppConfig],
  useFactory: (cfg) => cfg.llm.provider === 'openai-compatible' ? new OpenAiCompatibleLlmClient(cfg.llm) : new FakeLlmClient() }
// LlmModule is global (in InfraModule): both processes get the same client. Errors: LlmRateLimitedError (429/quota)
// and LlmUnavailableError (timeout, network, 5xx); callers decide their fallback. The request also carries `purpose`
// (moderation | commentary | ask | summary) for logs and the fake.
```

`OpenAiCompatibleLlmClient` speaks the de-facto standard `POST {LLM_BASE_URL}/chat/completions` API with plain `fetch`
(no vendor SDK): maps `fast`/`smart` to configured model names, applies the timeout, sends `response_format: json_object`
for JSON tasks unless `LLM_JSON_MODE=false`, converts 429 into `LlmRateLimitedError` and everything else into
`LlmUnavailableError`, never retries. `parseJsonObject` reads JSON even from models that wrap it in prose or fences.
`FakeLlmClient` returns deterministic canned responses for tests and keyless runs.

### 10.2 Commentary — producer/consumer + Decorator chain [A6, B1, A10, A11, A12]

```ts
interface Commentator { comment(facts: BallFacts, opts: { timeoutMs: number }): Promise<{ text; source: 'cache'|'llm'|'template' }> }

// ai-worker.module.ts (composition root). LLM_PROVIDER=fake → TemplateCommentator alone.
new CachingCommentator(cacheStore,                                   // A10: hit (re-checked by the guard) → no LLM call
  new GuardedCommentator(                                            // A12: error or failed check → template
    new BudgetedCommentator(new TokenBucket(perMin, perMin, now, perDay), // A11: no token / daily cap → error; 429 → pause 60 s
      new LlmCommentator(llm)),                                      // prompt = this ball's facts JSON only (M6a)
    new TemplateCommentator(), ROSTER))
```

Warm-up [A16]: `CommentaryWarmer` (Worker, background at boot, off with the fake provider or `COMMENTARY_WARMUP=false`)
runs `MatchEngine.start(cfg, cycle)` for the `lcm(scriptCount, 2)` distinct matches starting at the current loop,
groups `ballFacts` by innings, skips keys already cached (`existing(keys)`), and sends each innings to
`BatchCommentator` (one JSON call, ≤ 36 deliveries; each line `checkCommentary`-ed) with `COMMENTARY_WARMUP_GAP_MS`
(60 s) between calls; 429 → wait 60 s, retry ×3, then stop the run (quota spent; next boot resumes); rejected lines
get one more pass. Lines go into the same cache.

- `BallFacts` (`domain/commentary/ball-facts.ts`): ball "3.4", innings, batting team, bowler, batter, non-striker, runs
  off bat, extras + type, wicket, score/overs after, target. Cache key = sha256 of the facts JSON.
- Guard (`commentary-guard.ts`): one line, ≤ 160 chars; numbers and players ⊆ facts; events checked both ways: no
  claim that didn't happen (SIX/FOUR/boundary/OUT/catch/wicket words vs the ball) and a six, four or wicket must be
  called.
- `CommentaryService` (Worker) observes `ball.appended`: queue, concurrency 2. Per job: time left = 5 s − ball age;
  < 0.8 s → template; else LLM with timeout min(left − 0.3 s, 4 s). Save with `UPDATE balls SET commentary WHERE id = ?
  AND commentary IS NULL` (first line wins) → publish `{ type: 'commentary', ballSeq, text }`.
- Boot: up to 200 balls with `commentary IS NULL` get the template (covers a crash with jobs queued).
- API side: `Hub.broadcast` folds a `commentary` message into the ring-buffer copy of its ball, so replays from memory
  match replays from the database.

### 10.3 Ask the match — Builder + grounding guard [B7, A12]

```ts
const sheet = new FactSheetBuilder(match, ballsOfCurrentLoop).all().build();
// sections: score (+ chase: target, runsNeeded, ballsLeft, requiredRunRate), batting (runs, balls, 4s, 6s, SR,
// status), bowling (overs, runs charged, wickets, economy), extras by type, fallOfWickets, per-over runs (1-based),
// leaders (top scorers, best bowling, most 6s/4s — ties listed together), result.
```

Cricket rules encoded: wides aren't balls faced (no-balls are); byes/leg byes aren't charged to the bowler; run outs
aren't the bowler's wicket. `MatchFactsService.current()` caches the sheet per instance until `last_seq` changes.
The same sheet is served as `GET /api/matches/:id/scorecard` (types in `packages/shared/src/scorecard.ts`), so the web
scorecard and the AI always show the same numbers.

`POST /api/matches/:id/ask` uses `@OptionalAuth()`: no token → anonymous; a token that is present but invalid → 401.
`AskService.ask({ userId?, ip }, matchId, question)`:
1. Fact sheet (404 for an unknown match).
2. `directAnswer(question, sheet, ROSTER)` [A15] → if it answers: `200 { answer, refused: false, asOf, source: 'data' }`.
3. Rate limit `ASK_LIMIT_PER_MIN` (5) per user (`ask:u:<id>`) or per IP (`ask:ip:<ip>`), Redis sliding window → 429 +
   Retry-After.
4. `llm.complete({ purpose: 'ask', model: 'smart', temperature: 0, timeoutMs: 8000, system, user: FACTS + <<<question>>> })`;
   error → `503 ai_unavailable`.
5. Reply starting `REFUSAL` → `{ answer: REFUSAL, refused: true, source: 'ai' }`.
6. `checkGrounded(answer, { facts: sheet, alsoAllowed: [question], roster })` fails → refusal (reason logged).
7. `200 { answer, refused: false, asOf: { seq, innings, overs }, source: 'ai' }`.

### 10.4 Innings summary (G2)

`InningsSummaryService` (Worker) observes `ball.appended` with `inningsCompleted`: facts for that innings
(`.all().onlyInnings(n)`) → LLM (smart, JSON mode, 15 s) `{ summary, highlights: [3] }` → zod shape check (≤ 400 / ≤ 140
chars) + grounding check on every string → else `fallbackSummary(sheet)` (score line + top scorer, best bowler, biggest
over). Insert `innings_summaries` (PK = run once) → publish `innings_summary`. Boot: innings of the current loop that
ended without a summary get one. `GET /api/matches/:id/summaries` lists the current loop's summaries.

---

## 11. Auth module

| Class | Responsibility |
|---|---|
| `AuthController` | `POST /api/auth/signup` (201), `POST /api/auth/login` (200) |
| `AuthService` | lower-case email, `PasswordHasher` (scrypt) hash, unique violation → 409; login compares against a dummy hash when the user doesn't exist (same timing → no user enumeration) |
| `TokenService` | `jwt.signAsync({ sub, role, name })`, verify |
| `JwtAuthGuard` | reads `Authorization: Bearer`, verifies, sets `req.user`; 401 otherwise |
| `RolesGuard` + `@Roles()` | compares `req.user.role` with route metadata; 403 otherwise |
| `@CurrentUser()` | param decorator returning `req.user` |
| `AdminSeeder` | on boot (API), upserts the admin from env |

Signup schema (zod `strictObject`): `email` valid (trimmed, lower-cased), `password` 8–128 chars, `name` 1–40 chars.
Unknown fields such as `role` are rejected with 400. `@Auth()` / `@Auth('admin')` bundles both guards on a route.

Response: `{ token, user: { id, email, name, role } }`.

---

## 12. Errors

A global exception filter makes every error the same shape:

```json
{ "error": "over_locked", "message": "Over 3 of innings 1 has already started." }
```

| HTTP | `error` codes |
|---|---|
| 400 | `validation_failed` (+ `details[]`) |
| 401 | `unauthorized`, `invalid_credentials` |
| 403 | `forbidden` |
| 404 | `match_not_found` |
| 409 | `email_taken`, `already_predicted`, `over_locked` |
| 422 | `blocked_by_moderation` |
| 429 | `rate_limited` (+ `Retry-After` header) |
| 500 | `internal` (details only in logs) |

Logging: `nestjs-pino`, JSON logs with request id; never log passwords, tokens or full chat text on errors.

---

## 13. Web client (Next.js + shadcn/ui)

Next.js 16 (App Router, Cache Components) + React 19 + Tailwind CSS 4 + **shadcn/ui** (Radix base): accessible
primitives (tabs, toggle group, dialog, alert, table) copied into `components/ui/` so we own and restyle them.

```
apps/web/
  app/
    layout.tsx               fonts, AuthProvider, skip link, header, toaster, service worker registration
    page.tsx                 match list (live score, refreshed every 10 s)
    login/ signup/           AuthForm (?next= return path, same-site only)
    match/[id]/page.tsx      static shell + <Suspense> → MatchCentre (client)
    manifest.ts  icon.svg    PWA manifest and icons
  components/
    ui/                      shadcn components (generated, then themed)
    match/                   match-centre, scoreboard, ball-chip, ball-feed, scorecard-view, predict-panel,
                             leaderboard-panel, chat-panel, ask-panel, innings-summaries, ball-announcer
  lib/
    api.ts                   fetch wrapper: base URL, Bearer token, `{error,message}` → ApiError (+ Retry-After)
    auth.tsx                 session in localStorage via useSyncExternalStore (all tabs stay in step)
    feed-reducer.ts          pure reducer: (state, ServerMessage) → state          [PATTERNS C1]
    use-match-feed.ts        REST bootstrap + WebSocket with since-cursor resume   [C2]
    use-scorecard.ts         fact sheet per ball (≥ 1.5 s apart) + offline copy   [C4]
    ball-format.ts           chip label/colour and screen-reader text for a ball
    use-speech-input.ts      voice Ask (Web Speech API, bonus)
  public/sw.js               service worker (app shell only, never /api or /ws)   [C4]
```

**`useMatchFeed(matchId)`**
- Open: `GET /matches/:id`, then in parallel the last 150 balls (`/balls?since=lastSeq-150`), chat history, summaries
  and the leaderboard. Then the socket opens with `since=<last seq held>`, so anything bowled in between is replayed.
- Every message → `dispatch` (C1). The reducer drops balls with `seq ≤ lastSeq`, attaches `commentary` by `ballSeq`
  (holding it if it arrives first), dedupes chat by id and starts fresh when the demo match loops.
- On close: reconnect with exponential backoff 0.5 s → 10 s **plus 0–50 % jitter**, again with `since`. Reconnects at
  once on `online` and `visibilitychange`. Status: `connecting | live | reconnecting | offline` (pill on the board).
- `GET /matches/:id` is refetched only after balls that can move the predictable over (new over, over complete,
  wicket, target reached), not after every ball.

**Layout.** Phones: scoreboard, then a sticky, scrollable tab row (Live · Scorecard · Predict · Leaderboard · Chat ·
Ask). From 1024 px: scoreboard and ball-by-ball on the left, the other tabs on the right, so nothing live hides
behind a tab. Chat and Ask stay mounted when hidden, so a draft or an answer isn't lost on a tab switch.

**Look.** A cricket ground, not a dashboard: chalk page, outfield-green scoreboard, Barlow Condensed numerals (it
reads like a ground's scoreboard), ball chips coloured by outcome (blue four, gold six, leather-red wicket, dashed
extra). The one animation is a ball landing in the over strip; `prefers-reduced-motion` turns it off.

**UX states.** Skeletons while loading; empty states that say what to do ("No predictions in this match yet. Pick a
bucket above"); error alerts with a retry; 404 → link to the demo match; prediction form closed with the reason once
the over starts; 409/422/429 explained in words (chat shows a countdown from `Retry-After`).

**Accessibility.** Landmarks and a skip link; Radix tabs and toggle group (roles, arrow keys); every new live ball
read out in an `aria-live="polite"` region, wickets `assertive`, history not read; chat is `role="log"`; labelled
inputs; visible focus rings; tables with captions and `scope`; text contrast ≥ 4.5:1 (gold is only used as a
background under dark text, or on the dark board).

**Bonus.** PWA: manifest + service worker; the scorecard and last score open offline from this device's saved copy,
labelled "offline, after N overs" (C4). Voice Ask: a mic button where the browser supports speech recognition; the
text goes through the same Ask endpoint, so the same grounding rules apply.

**Config.** `NEXT_PUBLIC_API_URL` (build time). Unset in production: Caddy serves the web app, `/api` and `/ws` on one
origin. `next dev` defaults to `http://localhost:3001`.

Token storage: `localStorage` (the contract requires Bearer tokens). Trade-off: readable by XSS, so we never render
user HTML (chat is text only; React escapes it).

---

## 14. Test plan

| Layer | Tests |
|---|---|
| `domain/` (Vitest) | scoreboard with wides/no-balls/byes; overs text `0.6` never appears; `bucketFor` edges (5, 6, 10, 11); `pointsFor` matrix; `isGrounded`; rng determinism |
| Simulator (Vitest) | strike rotation, bowler change, innings end on overs/wickets/target, cycle reset; rebuild-from-balls produces the same next ball |
| Services (Vitest + fakes) | commentary decorator chain (cache hit, over budget, LLM error, guard rejects); moderation chain order |
| Contract (Supertest + `ws`, real Postgres + Redis) | all HLD §7 routes and codes; fan → 403 on simulate; duplicate prediction 409; locked over 409; 6th chat 429; abusive 422; WS: connect with `since`, receive missed balls in order, then live, no duplicates |
| Load (script) | 50 / 500 `ws` clients; every client gets every seq once, in order, within 1 s |
| Web (Vitest) | reducer (dedupe, history + live merge, commentary before its ball, match loop, chat dedupe); ball chip labels; backoff |
