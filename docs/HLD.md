# Krikbuzz Live — High-Level Design (HLD)

> Status: draft v2 (TypeScript stack) · Owner: Tanishq · Companion docs: [PATTERNS.md](./PATTERNS.md) (every pattern used, with code), [LLD.md](./LLD.md)

---

## 1. Problem in one paragraph

A live cricket match centre. A simulator bowls a ball for match `demo` at least every 3 s, forever.
Every connected fan must see each ball within **1 s**. A fan who drops off the network and comes back must get **every
missed ball, in order, before live ones**. Around the feed: per-over predictions with a leaderboard, moderated fan chat,
AI commentary per ball, and an "Ask the match" Q&A that never invents numbers.

## 2. Requirements → design drivers

| Req | What it forces in the design |
|---|---|
| M2 sequenced balls | `balls` is an append-only **event log** with a per-match, gap-free, ever-increasing `seq`. Scoreboard is a **projection** of the log. |
| M3 fan-out < 1 s + replay | WebSocket hub per instance, **Redis pub/sub** between instances, **subscribe-then-replay** on connect. |
| M4 predictions | Unique constraint = "one per fan per over". Lock check serialized against "over started" with a row lock. Scoring is **idempotent**. |
| M5 chat | Redis **sliding-window** rate limiter (works across instances), blocklist + LLM moderation → `422`. |
| M6a commentary | **In-process job queue** in the Worker, off the hot path (ball published first); cache + budget + output guard + template fallback, because the LLM free tier can't cover one call per ball (§9). |
| M6b ask | **Grounded generation**: numbers come from code (fact sheet from the ball log); LLM only phrases; a validator rejects any number or player not in the facts → refusal. |
| G1 2 instances | API instances are **stateless**; all single-writer jobs live in one **Worker** process. |
| "50 clients, every ball, < 1 s" | Serialize each ball once, send the same bytes to all sockets; per-connection bounded send queue. |

Non-functional targets: p99 ball fan-out < 300 ms on the demo box; zero lost/duplicated/out-of-order balls per client;
feed keeps running when the LLM is down or rate-limited.

## 3. Tech stack (decided)

Constraint from the organisers: only the suggested technologies (Next.js/React, Node/Express/NestJS, FastAPI, Spring Boot,
Postgres/MongoDB, ws/Socket.IO, Redis). We pick the most in-demand combination: **TypeScript end to end**.

| Layer | Choice | Note |
|---|---|---|
| Language | **TypeScript** (Node.js 24 LTS) on server and client | One language; message types shared between API and web. |
| API | **NestJS 12** (Express adapter, ESM) | Modules, dependency injection, guards, pipes: gives the modular monolith real boundaries. |
| WS hub | **`ws`** library on the same HTTP server, path `/ws` | **Not Socket.IO**: its Engine.IO protocol (handshake, `42[...]` frames) would fail the contract's plain-WebSocket test. |
| Validation | **zod** schemas via Nest 12's built-in `StandardSchemaValidationPipe` (`@Body({ schema })`) | Bad input → `400` before reaching services; one validation library for env and requests. |
| DB | **PostgreSQL 16 + Prisma 7** (driver adapter `@prisma/adapter-pg`) | Typed client + migrations; raw SQL (`$queryRaw`) for the seq allocation. |
| Pub/sub, rate limit | **Redis 7 + `ioredis`** | Separate connections for publish and subscribe (a subscribed connection can't run other commands). |
| Background jobs | In-process queue + Nest event emitter in the Worker | Commentary jobs are worthless after 5 s, so a durable queue (BullMQ) buys nothing; a boot catch-up covers restarts (decision 13). |
| Auth | `@nestjs/jwt` (HS256) + **scrypt** (Node built-in), `JwtAuthGuard` + `RolesGuard` behind one `@Auth('admin')` decorator | Role from DB, never from the request body. |
| LLM | **Any OpenAI-compatible provider** (Groq, OpenRouter, Gemini, OpenAI, Ollama…) via plain `fetch`, behind an `LlmClient` interface; chosen by config | No vendor SDK, no lock-in: switching provider is an env change. A non-compatible provider = one new adapter class. |
| Web | **Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS 4 + shadcn/ui** (Radix), hand-written service worker for the PWA | Live widgets are client components; shadcn gives accessible, mobile-friendly primitives we own and restyle; the scorecard opens offline. |
| Tests | **Vitest** (unit), **Supertest** + `ws` client (contract) against real Postgres/Redis | Vitest is NestJS 12's default. |
| Monorepo | npm workspaces: `apps/api`, `apps/web`, `packages/shared` | |
| Quality | oxlint (api), ESLint (web), Prettier, GitHub Actions CI (format, lint, typecheck, test, build) | |
| Hosting | **Oracle Cloud Always Free** VM + Docker Compose + Caddy (auto HTTPS) | Only $0 option that never sleeps (§11). |

Pinned versions (Dec 2026): Node 24, TypeScript 6.0 (the Nest CLI doesn't support TS 7 yet), NestJS 12,
Next.js 16, Prisma 7.10 (8.x is still a release candidate), ioredis 6, Vitest 4.

### 3.1 Why this stack over the other allowed options

- **Node vs Spring Boot / FastAPI.** The workload is I/O-bound: thousands of mostly idle sockets and a small JSON
  message every 2.5 s. Node's event loop handles that with very little memory per connection. One language across
  client and server means the `BallMessage` type is defined once in `packages/shared` and can't drift.
  Spring Boot is the closest alternative (also in high demand in India) but slower to build in a few days.
- **NestJS vs plain Express.** Express is lighter, but NestJS gives us modules, DI, guards and interceptors out of the
  box, which is exactly the structure the LLD patterns need. It runs on Express underneath.
- **Postgres vs MongoDB.** Our correctness guarantees are relational: unique constraints, row locks, transactions
  spanning ball + scoring. Postgres does all three natively.
- **`ws` vs Socket.IO.** The contract is plain WebSocket JSON. Socket.IO would need a custom client.
- **Next.js vs React + Vite.** Both work. Next.js is the most requested React framework in job listings, and its App
  Router gives us routing, layouts and an easy PWA setup.

### 3.2 Stack-specific rules (things Node makes easy to get wrong)

1. **Never block the event loop.** One thread serves every socket. Hash passwords with async `crypto.scrypt` (runs on the libuv thread pool), no sync file/crypto calls,
   no big loops in request handlers. A 200 ms block = a 200 ms delay for every fan on that instance.
2. **`JSON.stringify` once per ball**, then send the same string to every socket.
3. **Backpressure via `ws.bufferedAmount`.** If a socket has more than ~1 MB queued, terminate it; the client reconnects
   with `since` and replays (PATTERNS A7).
4. **Heartbeats.** Server pings every 25 s and terminates sockets that miss a pong. Mobile networks leave half-open
   sockets that would otherwise leak memory.
5. **Graceful shutdown.** Enable NestJS shutdown hooks: on `SIGTERM` stop accepting sockets, close them with code
   `1012` (service restart) so clients reconnect to the other instance.
6. **Prisma connection pool** sized per process (e.g. 10); two API instances + Worker stay well under Postgres's default 100.

## 4. Architecture style

**Modular monolith, deployed as 2 kinds of process.** One codebase, clear module boundaries, no microservices.

- **API process (×2, stateless)** — REST endpoints + WebSocket hub. Any instance can serve any fan.
- **Worker process (×1)** — everything that must happen *exactly once*: the ball simulator, commentary generation,
  over scoring, innings summaries. Running these in the API would double-bowl / double-score when we have 2 instances.

Why not microservices: one developer, days not months, and several steps need one DB transaction
(insert ball → detect over end → score predictions). Why not a single process: G1 needs 2 hub instances, and the
simulator must be a single writer. Module boundaries mean the hub (Realtime) is the first thing we could split out.

```mermaid
flowchart TB
    subgraph Clients
        W[Next.js PWA<br/>mobile browser]
    end
    subgraph Edge
        C[Caddy<br/>TLS + load balance]
        NX[Next.js server]
    end
    subgraph API["API process ×2 (stateless)"]
        A1[REST: auth, matches,<br/>predictions, chat, ask]
        H1[WebSocket hub<br/>per-match connection sets]
    end
    subgraph WK["Worker process ×1 (single writer)"]
        S[Ball simulator]
        CM[Commentary queue + generator]
        SC[Over scorer / innings summary]
    end
    PG[(PostgreSQL<br/>source of truth)]
    R[(Redis<br/>pub/sub + rate limits)]
    LLM[[LLM provider<br/>OpenAI-compatible API]]

    W -- HTTPS / WSS --> C --> A1 & H1
    C --> NX
    A1 --> PG
    A1 -- rate limit --> R
    A1 -- moderation / ask --> LLM
    A1 -- chat events,<br/>sim commands --> R
    S -- insert ball --> PG
    S -- publish ball --> R
    CM --> LLM
    CM -- publish commentary --> R
    SC --> PG
    SC -- publish over_result,<br/>leaderboard --> R
    R -- subscribe match:* --> H1
    R -- sim:commands --> S
```

## 5. Modules (inside the monolith)

| Module | Owns | Runs in |
|---|---|---|
| **Auth** | users, signup/login, JWT, roles, admin seeding | API |
| **Feed** | matches, balls, scoreboard projection, `GET /balls?since` | API (read), Worker (write) |
| **Realtime** | WS endpoint, connection registry, Redis subscriber, replay | API |
| **Simulator** | match engine, admin commands | Worker |
| **Predictions** | place prediction, lock, score over, leaderboard | API (place, read), Worker (score) |
| **Chat** | post message, rate limit, moderation | API |
| **AI** | LLM client, commentary, ask, moderation, summaries, guardrails | both |

Repository layout (npm workspaces):

```
krikbuzz-live/
  apps/
    api/                      NestJS project, two entrypoints from one codebase
      src/
        main.ts               API process: HTTP + /ws  (run ×2)
        worker.ts             Worker process: simulator, over scoring, commentary, innings summaries (run ×1)
        domain/               Ball, Scoreboard, buckets, scoring rules: pure TS, no I/O → easy unit tests
        modules/
          auth/  feed/  realtime/  simulator/  predictions/  chat/  ai/
        infra/                prisma.service.ts, redis.module.ts, llm/
      prisma/schema.prisma    data model + migrations
      test/                   contract tests (Supertest + ws) against krikbuzz_test
    web/                      Next.js App Router + Tailwind
  packages/
    shared/                   message + DTO types used by api and web (BallMessage, ScoreSnapshot, …)
  deploy/                     docker-compose.yml, Caddyfile, Dockerfiles
  docs/                       HLD.md, LLD.md, PATTERNS.md
```

The API and Worker share the same modules; each entrypoint simply imports a different root module
(`ApiModule` vs `WorkerModule`). NestJS's `NestFactory.createApplicationContext` runs the Worker without an HTTP server.

## 6. Data model

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : places
    USERS ||--o{ CHAT_MESSAGES : writes
    MATCHES ||--o{ BALLS : has
    MATCHES ||--o{ PREDICTIONS : has
    MATCHES ||--o{ OVER_RESULTS : has
    MATCHES ||--o{ CHAT_MESSAGES : has
    MATCHES ||--o{ INNINGS_SUMMARIES : has

    USERS { uuid id PK; text email UK; text name; text password_hash; text role; timestamptz created_at }
    MATCHES { text id PK; text name; text team_a; text team_b; int overs_per_innings; int cycle; int innings; int current_over; bigint last_seq; text status }
    BALLS { bigint id PK; text match_id FK; bigint seq; int cycle; int innings; int over; int ball_in_over; text batter; text non_striker; text bowler; int runs_bat; int extras; text extra_type; bool is_legal; text wicket_kind; text player_out; jsonb score_after; text commentary; timestamptz created_at }
    PREDICTIONS { bigint id PK; uuid user_id FK; text match_id FK; int cycle; int innings; int over; text bucket; int points; timestamptz created_at }
    OVER_RESULTS { text match_id; int cycle; int innings; int over; int runs; text bucket; timestamptz scored_at }
    CHAT_MESSAGES { bigint id PK; text match_id FK; uuid user_id FK; text text; timestamptz created_at }
    INNINGS_SUMMARIES { text match_id; int cycle; int innings; text summary; jsonb highlights }
```

Key constraints (these *are* the correctness guarantees):

| Constraint | Guarantees |
|---|---|
| `UNIQUE (match_id, seq)` on balls | no duplicate / ambiguous ball order |
| `UNIQUE (user_id, match_id, cycle, innings, over)` on predictions | one prediction per fan per over, even under concurrent requests |
| `PK (match_id, cycle, innings, over)` on over_results | an over is scored exactly once (idempotent scorer) |
| `UNIQUE lower(email)` on users | no duplicate accounts |

**The looping match and `cycle`.** `demo` loops forever, so "innings 1, over 3" happens again every loop. `seq` never
resets (clients rely on it). Instead `matches.cycle` increments each loop, and predictions/over results are keyed by
cycle. The API contract still takes `{innings, over}`; the server fills in the current cycle.

**Scoreboard.** Derived from balls: runs = Σ(runs_bat + extras), wickets = count(wicket), overs = legal balls as
`O.B`, run rate = runs × 6 / legal balls. Each ball row also stores `score_after` (snapshot) so every WS message carries
the exact scoreboard after that ball: clients never compute cricket rules themselves.

## 7. API contract

### REST (required by tests, plus our additions marked *)

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `GET /api/health` | – | `{ "status": "ok" }` | |
| `POST /api/auth/signup` `{email,password,name}` | – | `201 { token, user }` (role always `fan`) | 400 invalid, 409 email taken |
| `POST /api/auth/login` `{email,password}` | – | `200 { token, user }` | 401 |
| `GET /api/matches` | – | list of matches with live score | |
| `GET /api/matches/:id` * | – | match + scoreboard + current/next over | 404 |
| `GET /api/matches/:id/balls?since=<seq>` | – | `{ "balls": [ ...every ball with seq > since, ascending ] }` | 404 |
| `POST /api/matches/:id/predictions` `{innings,over,bucket}` | fan/admin | `201` prediction | 400 bad bucket, 401, 409 `already_predicted` / `over_locked` |
| `GET /api/matches/:id/leaderboard` | – | `{ "leaderboard": [{ userId, name, points, rank }] }` | 404 |
| `GET /api/matches/:id/predictions/me` * | fan/admin | `{ predictions, totalPoints, rank }` | 401, 404 |
| `POST /api/matches/:id/chat` `{text}` | fan/admin | `201` message | 401, 422 `blocked_by_moderation`, 429 + `Retry-After` |
| `GET /api/matches/:id/chat?before=&limit=` * | – | `{ messages: [...] }` newest first | 404 |
| `GET /api/matches/:id/scorecard` | public | `200` the fact sheet: score, batting and bowling cards, extras, fall of wickets, over-by-over, leaders, chase, result (the same data Ask answers from) | 404 |
| `POST /api/matches/:id/ask` `{question}` | anyone (token optional) | `200 { "answer": "...", refused, asOf, source }` (refusals are also 200) | 400, 401 (invalid token), 404, 429, 503 `ai_unavailable` |
| `GET /api/matches/:id/summaries` * | – | `{ summaries: [{ innings, summary, highlights[3] }] }` (G2) | 404 |
| `POST /api/matches/:id/simulate` `{action?}` | **admin** | `202` | 401, 403 for fans |

`simulate` actions: `ball` (bowl one now, default), `pause`, `resume`, `reset`, `speed {ms}` (clamped to ≤ 3000).

### WebSocket `GET /ws?matchId=demo&since=<seq>`

Server → client messages (JSON text frames). **Only `ball` messages carry `seq`**, so a client (or test) can assert
"seq strictly increasing" across the stream without other messages interfering.

```jsonc
{ "type": "ball", "seq": 1042, "matchId": "demo", "innings": 1, "over": 3, "ballInOver": 4,
  "batter": "R. Sharma", "bowler": "M. Starc", "runs": 4, "extras": 0, "extraType": null, "isLegal": true,
  "wicket": null,
  "score": { "runs": 38, "wickets": 1, "overs": "3.4", "runRate": 10.36 } }

{ "type": "commentary", "ballSeq": 1042, "text": "Short and wide, Sharma carves it over point for FOUR!" }
{ "type": "over_result", "innings": 1, "over": 3, "runs": 12, "bucket": "11+" }
{ "type": "leaderboard", "top": [ { "name": "Asha", "points": 30, "rank": 1 } ] }
{ "type": "chat", "id": 991, "user": "Asha", "text": "What a shot!", "at": "..." }
{ "type": "innings_summary", "innings": 1, "summary": "...", "highlights": ["...", "...", "..."] }
{ "type": "match_state", "cycle": 7, "innings": 2, "nextOver": 4, "status": "live" }   // sent on connect
```

`since` semantics: send every ball with `seq > since`. Missing `since` → no replay, live only (client loads history via REST).
The WebSocket replay is capped at the newest `WS_REPLAY_LIMIT` (default 5000 ≈ 3.5 h) missed balls; deeper history is
for `GET /balls?since=`. Bad upgrades are rejected with an HTTP status before the socket opens: no/invalid `matchId`
or `since` → 400, unknown match → 404.
`over` is **0-based** everywhere (ball `3.4` is `over: 3`), so the number a client reads from a ball is the number it predicts on.

## 8. Key flows

### 8.1 A ball's life (target < 1 s end to end; expected ~20–50 ms)

```mermaid
sequenceDiagram
    participant S as Simulator (Worker)
    participant PG as Postgres
    participant R as Redis
    participant H as Hub (each API instance)
    participant F as Fans
    participant Q as Commentary queue
    S->>PG: BEGIN; UPDATE matches SET last_seq=last_seq+1 RETURNING; INSERT ball; COMMIT
    S->>R: PUBLISH match:demo {type:ball, seq,...}
    R-->>H: message
    H->>F: same bytes to every socket of match demo
    S-)Q: queue.add('comment', ball)  (fire-and-forget, ~1 ms)
    Q-->>R: later: PUBLISH {type:commentary, ballSeq}
    Note over S: if 6th legal ball → over scorer (8.3)
```

Write to DB **before** publishing: anything a fan has seen is guaranteed to be replayable.

### 8.2 Reconnect with missed balls (M3)

```mermaid
sequenceDiagram
    participant F as Fan (last saw seq 100)
    participant H as Hub
    participant PG as Postgres
    F->>H: WS /ws?matchId=demo&since=100
    H->>H: 1. register socket → live balls now queue up (not sent yet)
    H->>PG: 2. SELECT balls WHERE seq > 100 ORDER BY seq
    PG-->>H: 101..140
    H->>F: 101..140 (lastSent = 140)
    H->>F: 3. drain queue, skip seq ≤ 140 (dedupe), then stream live 141, 142...
```

Subscribing **before** reading the DB closes the gap where a ball committed between "read DB" and "subscribe" would be lost.
Dedupe by `seq` handles the overlap. If a live ball arrives with `seq > lastSent + 1` (gap), the hub back-fills from the DB first.
The client also dedupes by `seq` and reconnects with exponential backoff + jitter.

### 8.3 Over ends → predictions scored

1. Simulator inserts the 6th legal ball of over *n* (or the innings ends mid-over).
2. Scorer, one transaction: `INSERT over_results` (PK makes it run-once) → compute bucket → `UPDATE predictions SET points =
   CASE bucket WHEN actual THEN 10 WHEN adjacent THEN 3 ELSE 0 END` for that over.
3. Publish `over_result` + new `leaderboard` top 10.

**Locking.** A prediction for over *n* is accepted only if no ball of over *n* exists. The check and the insert run in a
transaction that takes `SELECT ... FROM matches WHERE id=@id FOR SHARE`; the simulator's `UPDATE matches SET last_seq`
needs that row too, so "prediction accepted" and "over started" can never interleave. Because the simulator must bowl at
least every 3 s, there is no long break between overs: fans predict over *n+1* while over *n* is in progress.

Bucket rules: `0-5`, `6-10`, `11+` on total runs in the over (bat + extras). "Next one" = adjacent bucket:
`0-5↔6-10`, `6-10↔11+`. Exact = 10 points, adjacent = 3, else 0.

### 8.4 Chat message

Auth → **rate limit** (Redis, 5 posted messages per rolling 10 s per user per match, else `429`) → **moderation** (local
blocklist, then LLM classifier; abusive → `422`, and the slot is given back) → insert → publish `chat` → every instance
fans out. Moderation attempts have their own cap (10 per 10 s) so blocked spam can't burn the LLM quota.
If the LLM is down, the blocklist still runs and the message is allowed (fail-open on availability, documented).

### 8.5 Ask the match

0. **Fast path** (PATTERNS A15): common questions (score, top scorer, best bowler, run rates, a named player's line,
   extras, result, who's batting) are answered by code straight from the fact sheet. No LLM call, no quota, works when
   the LLM is down. Everything else continues below.
1. Build a **fact sheet** from SQL: score, batting card (runs, balls, 4s, 6s, SR), bowling card, extras, fall of wickets,
   last over, partnerships. Cached per `(matchId, last_seq)`.
2. Prompt: system rules ("use only FACTS; if the facts don't contain it, reply exactly with the refusal line"), facts JSON,
   question.
3. **Validator**: every number in the answer must appear in the facts (or the question). Fail → refusal.
4. Off-topic / speculative questions ("who will win?", "Kohli's career average") → refusal.

## 9. LLM budget (why commentary isn't "just call the LLM per ball")

Free LLM tiers are small: OpenRouter's `:free` models allow **20 requests/min and 50/day** (1,000/day once $10 of credits
have been bought); Groq's free plan, measured from its `x-ratelimit-*` response headers, allows **10 requests/min,
100/day and 8,000 tokens/min per model** (an Ask with the full fact sheet is ~1.6K tokens). Limits change: check the provider.
The design must work within any of them.
The simulator produces 1 ball / 2.5 s = **~34,500 balls/day**. So one LLM call per ball would hit the daily cap within the first hour.

Design:
- **Seeded simulator.** Each cycle uses `seed = cycle % 5`, so the match is one of 5 scripted-but-random matches (10 with
  the batting order alternating): **560 distinct deliveries** in total.
- **Commentary warm-up** (PATTERNS A16): at Worker boot, AI lines for all 560 are written in batches, one LLM call per
  innings (~20 calls, paced under the tokens-per-minute limit), each line checked by the guard. Once done, every ball's
  commentary is an AI line from the cache, at no quota cost. (Before this, the per-ball budget gave AI lines on ~3.5% of
  balls.)
- **Commentary cache** keyed by a hash of the ball facts. Warm-up and live lines both land there.
- **Token-bucket budget for LLM calls only** (e.g. 20/min for commentary) reserves quota for ask, moderation and summaries; each uses a
  different model where possible (limits are per model).
- **Staleness rule**: a commentary job older than 5 s skips the LLM (late commentary is useless).
- **Template fallback** when budget/LLM is unavailable: `"{bowler} to {batter}, FOUR! ..."`. The feed never waits.
- Admin `simulate ball` creates new (uncached) balls, which use the LLM if budget allows, otherwise template.

## 10. Security

- Passwords: `scrypt` (N=16384, r=8, p=1, 16-byte salt; Node built-in, async on the thread pool, no native module to build on Arm); constant-time compare; never logged. JWT HS256, 12 h expiry, secret from env.
- Role from the DB, put into the token at login; signup can't set role (strict zod schema: an unknown `role` field → 400); admin
  seeded from `ADMIN_EMAIL`/`ADMIN_PASSWORD` env.
- Authorization on the server: `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles('admin')` on `/simulate`; fans get `403`.
- `helmet` for security headers.
- Input validation on every body; chat text max 280 chars; CORS limited to the web origin.
- LLM prompt injection: user text is passed as data inside delimiters, never as system instructions; outputs are
  validated (numbers) and length-capped.
- Rate limits: chat (spec), ask (e.g. 5/min/user), login (brute-force).

## 11. Deployment

**Oracle Cloud Always Free** Arm VM (always-on; needs card verification, no charge) running Docker Compose:

```
caddy (443) ─┬─ /api/*, /ws → api-1, api-2 (round robin, WebSocket aware)
             └─ /*          → web (Next.js standalone server)
worker ×1 · postgres ×1 · redis ×1
```

Domain: free subdomain (DuckDNS or `<ip>.sslip.io`) so Caddy can get a Let's Encrypt cert → `https://` + `wss://`.
Frontend is served from the same origin, so no CORS or mixed-content issues.

Fallback if Oracle has no Arm capacity: Koyeb/Render free web service + Neon (Postgres) + Upstash (Redis) + an uptime
pinger. Free web services **sleep**, which stops the simulator, so this is a backup only.

## 12. Testing

Measured locally (1 Worker, 2 API instances, `scripts/ws-load-test.ts`): 50 clients → 50/50 complete and in order,
latency p95 27 ms / max 27 ms; 500 clients → 500/500, p95 49 ms / max 84 ms (budget: 1000 ms).


- **Unit** (Vitest, `domain/`): scoreboard projection (wides/no-balls don't add legal balls), bucket + points, over-end
  detection, number guard, rate limiter math. The LLM is replaced by a `FakeLlmClient`.
- **Contract** (Vitest + Supertest + `ws` client, against a dedicated `krikbuzz_test` database and Redis db 1 — Docker locally, service containers in CI): every route in §7, role enforcement, duplicate
  prediction → 409, locked over → 409, chat 6th message → 429, abusive → 422, WS replay order.
- **Load**: a Node script opening 50 (and 500) `ws` clients, asserting every seq arrives once, in order, < 1 s after the ball's `ts`.
- **Web**: React Testing Library for key components; Playwright smoke test (load, see a ball arrive).

## 13. What breaks first at 100,000 fans

| # | Bottleneck | Why | Fix |
|---|---|---|---|
| 1 | **Reconnect storm on Postgres** | A mobile network blip → tens of thousands reconnect at once with `since` → thousands of replay queries in the same second. | **Built:** per-instance ring buffer of the last 500 balls per match (PATTERNS A14), so replays come from RAM and only long absences hit the DB. Plus client backoff + jitter. |
| 2 | **Hub capacity** | 100k sockets × buffers; a Node process uses one core for its event loop. | One API process per core, ~10–20 processes behind an LB; serialize once per ball; raise `ulimit -n`; no sticky sessions needed (stateless). |
| 3 | **Chat fan-out** | Messages × fans grows fast: 100 msg/s × 100k = 10M sends/s. | Shard chat into rooms, slow mode, sample what each fan sees, separate chat hub. |
| 4 | **Prediction spike before an over** | Everyone submits in the same ~15 s; the `FOR SHARE` lock contends with the simulator. | Queue predictions, lock by `over_started` flag in Redis, batch-insert; leaderboard in a Redis sorted set. |
| 5 | **LLM quotas** | Ask × 100k users. | Answer cache per (normalized question, last_seq), paid tier, per-user quotas. |

Redis pub/sub itself is not the issue: one message per ball to ~20 subscribers.

## 14. Decisions log and assumptions

| # | Topic | Decision | Status |
|---|---|---|---|
| 1 | `GET /api/matches` shape | `{ "matches": [...] }`, consistent with `{ "balls": [...] }` | Tentative: ask AccioJob support to confirm |
| 2 | "3 for the next one" | Adjacent bucket: `0-5↔6-10`, `6-10↔11+` | Assumed |
| 3 | Demo match length | **5 overs per innings**, env `OVERS_PER_INNINGS` (any value 1–50) | Decided 2026-12-22 |
| 4 | Ball interval | 2.5 s, env `BALL_INTERVAL_MS` (clamped to ≤ 3000) | Decided |
| 5 | Admin credentials for graders | Seeded from env, shared in the submission | Decided |
| 6 | Hosting | Oracle Cloud Always Free (user creating the account) | Decided 2026-12-22 |
| 7 | Leaderboard scope | All-time points per match id (across loops) | Assumed |
| 8 | Player names | Real team names, **fictional players** (the simulator invents stats; no fake numbers on real people) | Decided |
| 9 | `GET /balls` without `since` | Same as `since=0` (whole history); optional `limit` ≤ 5000 | Decided |
| 10 | WS replay depth | Newest `WS_REPLAY_LIMIT` (5000) missed balls; older via REST. Protects a `since=0` connect after days of looping (≈34k balls/day) | Decided |
| 11 | WS greeting | First frame is `match_state` (no `seq`); only `ball` frames carry `seq` | Decided |
| 12 | LLM provider is config, not code | One adapter for the OpenAI-compatible chat API (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_*`) covers Groq, OpenRouter, Gemini, OpenAI, Ollama; no vendor SDK. |
| 13 | No BullMQ | Commentary runs on an in-process queue in the Worker: a line is useless after `COMMENTARY_STALE_MS` (5 s), so persisting jobs across restarts buys nothing; on boot, balls without commentary get the template. |
| 14 | Ask is open to anyone; LLM questions 5/min | The spec's contract shows no token, so Ask accepts anonymous fans (an invalid token is still 401). Common questions are answered by code (no LLM, unlimited). Questions that need the LLM are limited per user, or per IP when anonymous (`ASK_LIMIT_PER_MIN`; `TRUST_PROXY` so the IP is the fan's behind Caddy). LLM down → common questions still answered; others `503 ai_unavailable`, never an unchecked answer. |
| 15 | Free tier = OpenRouter, 50 requests/day | Without $10 of credits OpenRouter allows 20/min and 50/day on `:free` models. Commentary is capped (`LLM_COMMENTARY_PER_DAY`, e.g. 15) so moderation, Ask and summaries keep working; templates + cache cover the rest. Reasoning models are run with reasoning off via `LLM_EXTRA_BODY` (else they spend `max_tokens` thinking and return nothing). Models chosen by live probing: fast `nvidia/nemotron-3.5-lightning:free`, smart `nvidia/nemotron-3.5-super-vl:free`. |
| 16 | Provider = Groq, `qwen/qwen3.8-27b` for both roles | Probed with the app's own prompts and guards (Dec 2026): Qwen 3.8 27B answered 7/7 Ask checks correctly (incl. tied leaders, refusals, a prompt injection), wrote valid grounded summary JSON and lively commentary in 150–900 ms. It is the only free Groq model whose reasoning can be switched off (`LLM_EXTRA_BODY='{"reasoning_effort":"none"}'`); GPT-OSS 120B/20B can only lower it, so with our small `max_tokens` they returned nothing (moderation then failed open). One model = one quota (100/day), so commentary is capped at 40/day. Caveat: Qwen 3.8 is a Groq *preview* model; switching back to OpenRouter is the commented lines in `.env`. Supersedes the model choice in 15. |
| 17 | Production provider = Gemini, `gemini-3.5-flash-lite` for both roles | Groq's free plan dropped to 100 requests/day per model, which a 24/7 demo spends before graders arrive. Same app prompts and guards on Gemini (Dec 2026): contract test 31/31, Ask refused off-topic and prompt-injection questions and answered over/bowler questions from the facts, the LLM moderator blocked an insult the blocklist misses, summaries passed the grounding guard. Thinking cannot be switched off on Gemini 3 models, so `reasoning_effort` is `minimal`. Gemini answers in ~0.6–1 s with rare 5 s spikes (Groq: 0.15–0.9 s), so the moderation wait is configurable (`LLM_MODERATION_TIMEOUT_MS`, 3000 in production; on timeout the message is let through after the blocklist). Switching back to Groq is env only (`.env.example`). Supersedes 16 for production. |
| 18 | Production database = Supabase free Postgres (Mumbai, session pooler), not Render's | Render's free Postgres is deleted 30 days after creation, but the demo must stay up past that. Supabase free keeps the data (500 MB; we use ~10 MB thanks to ball retention). The session pooler is used because Supabase's direct host is IPv6-only and Render egress is IPv4. Costs: ~55 ms Singapore↔Mumbai per query (live balls go through Redis, so fan latency is unaffected), the pooler caps clients at ~15, so `DATABASE_POOL_MAX=5` per process, and TLS without CA verification (`sslmode=no-verify`) because Supabase signs with its own CA. Inactivity pause (7 days) doesn't apply: the Worker writes every few seconds. |
