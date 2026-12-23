# Krikbuzz Live

A real-time cricket match centre: a live ball-by-ball scoreboard, over predictions with a leaderboard, moderated fan
chat, AI commentary and "Ask the match". The demo match `demo` is always live, driven by a built-in ball simulator.

> Status: **project skeleton**. Health endpoint, config, database schema and CI are in place; features land module
> by module (see [Roadmap](#roadmap)).

## Design docs

| Doc                                  | What's in it                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------- |
| [docs/HLD.md](docs/HLD.md)           | Architecture, data model, API + WebSocket contract, key flows, scaling to 100k fans, decisions log |
| [docs/LLD.md](docs/LLD.md)           | Modules, classes, schema, algorithms (seq allocation, replay, prediction lock, scoring)            |
| [docs/PATTERNS.md](docs/PATTERNS.md) | Every design pattern used: the problem, why, code, trade-off                                       |

## Stack

TypeScript everywhere · **NestJS 12** API + Worker · **`ws`** WebSockets · **PostgreSQL 16 + Prisma 7** ·
**Redis 7** (pub/sub, rate limits) · **Next.js 16** + Tailwind · **any OpenAI-compatible LLM** (Groq, OpenRouter, Gemini, Ollama…) · **Vitest** + Supertest ·
Docker Compose + Caddy on Oracle Cloud.

```
apps/api        NestJS: src/main.ts (API, run x2) and src/worker.ts (Worker, run x1)
apps/web        Next.js App Router
packages/shared WebSocket + REST contract types shared by api and web
docs/           HLD, LLD, patterns
```

## Run locally

Prerequisites: Node 24 (`nvm use`), Docker.

```bash
cp .env.example .env          # then set JWT_SECRET and ADMIN_* (LLM_PROVIDER=fake works without any LLM key)
npm install                   # also builds packages/shared and generates the Prisma client
npm run dev:deps              # Postgres + Redis in Docker
npm run db:migrate            # create tables
npm run db:seed               # create the "demo" match

npm run dev:api               # http://localhost:3001/api/health → {"status":"ok"}, ws://localhost:3001/ws?matchId=demo&since=0
npm run dev:worker            # simulator + background jobs
npm run dev:web               # http://localhost:3000 → open the demo match (talks to the API on :3001)
```

The web app is mobile-first: live scoreboard, ball-by-ball with AI commentary, scorecard, over predictions,
leaderboard, fan chat and "Ask the match" (also by voice). It installs as a PWA and the scorecard opens offline.
For a production build pointed at another API: `NEXT_PUBLIC_API_URL=https://api.example npm run build -w @krikbuzz/web`
(leave it unset when the web app, `/api` and `/ws` share one origin).

## Quality checks

```bash
npm run lint          # oxlint (api), eslint (web)
npm run typecheck
npm test              # unit tests (Vitest: api + web)
npm run test:e2e      # contract tests against the HTTP API
npm run format:check
npm run smoke -w @krikbuzz/api   # boots the BUILT api + worker, checks they serve, then runs the contract test
```

Black-box contract test: the spec's required contract and core rules over HTTP + WebSocket only (auth, balls replay,
scoreboard recount, WS reconnect, predictions locking, chat limit + moderation, Ask, admin-only simulate), against
local or deployed servers:

```bash
npm run contract                                        # http://localhost:3001
npm run contract -- --url https://krikbuzz.example.com  # the live link
```

WebSocket load test (what the graders run: N fans, every ball, in order, < 1 s), against local or deployed servers:

```bash
cd apps/api
npx tsx scripts/ws-load-test.ts --url ws://localhost:3001,ws://localhost:3002 --clients 50 --seconds 30
```

Locally with 2 API instances: 50 clients → p95 27 ms; 500 clients → p95 49 ms, max 84 ms, all complete and in order.

CI (`.github/workflows/ci.yml`) runs all of the above against real Postgres and Redis on every push and PR.

## Configuration

All settings are environment variables, validated at startup (see `.env.example` and
`apps/api/src/config/app-config.ts`). Notable ones:

| Variable                                         | Default       | Meaning                                                                                                                 |
| ------------------------------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `OVERS_PER_INNINGS`                              | `5`           | Length of the demo match                                                                                                |
| `BALL_INTERVAL_MS`                               | `2500`        | Time between balls (max 3000)                                                                                           |
| `LLM_PROVIDER`                                   | `fake`        | `openai-compatible` for real AI (+ `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_FAST`/`_SMART`), `fake` for canned answers |
| `CHAT_LIMIT` / `CHAT_WINDOW_MS`                  | `5` / `10000` | Chat rate limit                                                                                                         |
| `LLM_COMMENTARY_PER_MIN` / `COMMENTARY_STALE_MS` | `20` / `5000` | LLM commentary budget; older than this → template                                                                       |
| `ASK_LIMIT_PER_MIN`                              | `5`           | Ask the match questions per user per minute                                                                             |

## Roadmap

- [x] Skeleton: monorepo, config, Prisma schema + migration, health, error format, CI
- [x] Auth + roles (M1)
- [x] Simulator + feed + scoreboard (M2)
- [x] WebSocket hub, Redis fan-out, reconnect replay (M3, G1)
- [x] Predictions + leaderboard (M4)
- [x] Chat + rate limit + moderation (M5)
- [x] AI commentary, Ask the match, innings summary (M6, G2)
- [ ] Web UI (M7) + PWA
- [ ] Deployment (Oracle Cloud) + load test
