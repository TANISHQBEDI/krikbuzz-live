import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Redis } from 'ioredis';
import { MatchEngine, type EngineConfig } from '../../domain/simulator/match-engine.js';
import { DEMO_TEAMS } from '../../domain/simulator/squads.js';
import type { BallDraft } from '../../domain/simulator/types.js';
import { AppConfig } from '../../config/app-config.js';
import type { Ball } from '../../generated/prisma/client.js';
import { SIM_COMMANDS_CHANNEL } from '../../infra/events/channels.js';
import { EventPublisher } from '../../infra/events/event-publisher.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { toBallMessage } from '../feed/ball.mapper.js';
import { BallRepository } from '../feed/ball.repository.js';
import { FeedWriter } from './feed-writer.js';
import { type SimCommand, SimCommandSchema } from './sim-command.js';
import { BALL_APPENDED } from './simulator.events.js';

export const DEMO_MATCH_ID = 'demo';
const PAUSE_AUTO_RESUME_MS = 60_000;

/**
 * Drives the always-live demo match (Worker process only, exactly one instance).
 * Each tick: engine.next() → store (seq allocated in the DB) → publish to Redis → schedule the next tick.
 * The DB write happens before publishing, so anything a fan sees can be replayed later.
 */
@Injectable()
export class SimulatorService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(SimulatorService.name);
  private readonly engineCfg: EngineConfig;
  private engine!: MatchEngine;
  private intervalMs: number;
  private timer: NodeJS.Timeout | undefined;
  private pauseTimer: NodeJS.Timeout | undefined;
  private paused = false;
  private ticking = false;
  private stopped = false;
  private subscriber: Redis | undefined;

  constructor(
    config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly balls: BallRepository,
    private readonly writer: FeedWriter,
    private readonly publisher: EventPublisher,
    private readonly events: EventEmitter2,
  ) {
    this.engineCfg = {
      oversPerInnings: config.sim.oversPerInnings,
      teams: DEMO_TEAMS,
      scriptCount: config.sim.scriptCount,
    };
    this.intervalMs = config.sim.ballIntervalMs;
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.ensureDemoMatch();
    await this.restore();
    await this.listenForCommands();
    this.schedule(0);
    this.log.log(
      `Simulating "${DEMO_MATCH_ID}": ${this.engineCfg.oversPerInnings} overs/innings, a ball every ${this.intervalMs} ms`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.pauseTimer);
    await this.subscriber?.quit().catch(() => undefined);
  }

  // ---- the loop -------------------------------------------------------------------------------

  /** Recursive setTimeout (not setInterval): a slow DB write can never cause two overlapping ticks. */
  private schedule(delayMs = this.intervalMs): void {
    clearTimeout(this.timer);
    if (this.stopped || this.paused) return;
    this.timer = setTimeout(() => {
      void this.tick().finally(() => this.schedule());
    }, delayMs);
  }

  /** Bowls one ball. Public for tests. */
  async tick(): Promise<Ball | null> {
    if (this.ticking) return null;
    this.ticking = true;
    try {
      const draft = this.engine.next();
      const row = await this.writer.append(DEMO_MATCH_ID, draft);
      await this.publisher.publish(DEMO_MATCH_ID, toBallMessage(row)); // critical path, before any side effect
      // Side effects (over scoring, commentary, ...) are observers: they never delay the next ball (PATTERNS B8).
      this.events.emit(BALL_APPENDED, row);
      return row;
    } catch (err) {
      // The engine advanced but the ball may not be stored: rebuild from the database so they agree again.
      this.log.error(`Tick failed: ${(err as Error).message}. Resyncing from the database.`);
      await this.restore().catch((e: Error) => this.log.error(`Resync failed: ${e.message}`));
      return null;
    } finally {
      this.ticking = false;
    }
  }

  // ---- restart safety -------------------------------------------------------------------------

  private async ensureDemoMatch(): Promise<void> {
    const [a, b] = DEMO_TEAMS;
    await this.prisma.match.upsert({
      where: { id: DEMO_MATCH_ID },
      create: {
        id: DEMO_MATCH_ID,
        name: `${a.name} vs ${b.name} (Demo)`,
        teamA: a.name,
        teamB: b.name,
        oversPerInnings: this.engineCfg.oversPerInnings,
      },
      update: { oversPerInnings: this.engineCfg.oversPerInnings, status: 'live' },
    });
  }

  /**
   * Rebuilds the engine from the ball log: replays the current cycle's deliveries (deterministic) and checks the
   * last one matches what's stored. If not (e.g. OVERS_PER_INNINGS changed), starts a fresh cycle.
   */
  private async restore(): Promise<void> {
    const last = await this.balls.last(DEMO_MATCH_ID);
    if (!last) {
      this.engine = MatchEngine.start(this.engineCfg, 1);
      return;
    }
    const delivered = await this.balls.countInCycle(DEMO_MATCH_ID, last.cycle);
    const { engine, last: replayed } = MatchEngine.resume(this.engineCfg, last.cycle, delivered);
    if (replayed && sameDelivery(replayed, last)) {
      this.engine = engine;
      this.log.log(`Resumed cycle ${last.cycle} after ${delivered} deliveries (seq ${last.seq})`);
    } else {
      this.engine = MatchEngine.start(this.engineCfg, last.cycle + 1);
      this.log.warn(`Stored cycle ${last.cycle} doesn't match the engine; starting cycle ${last.cycle + 1}`);
    }
  }

  // ---- admin commands (from POST /api/matches/:id/simulate via Redis) ------------------------

  private async listenForCommands(): Promise<void> {
    this.subscriber = this.redis.duplicate();
    this.subscriber.on('message', (_channel: string, raw: string) => {
      const parsed = SimCommandSchema.safeParse(safeJson(raw));
      if (!parsed.success || parsed.data.matchId !== DEMO_MATCH_ID) return;
      void this.handle(parsed.data);
    });
    await this.subscriber.subscribe(SIM_COMMANDS_CHANNEL);
  }

  /** Public for tests. */
  async handle(cmd: SimCommand): Promise<void> {
    this.log.log(`Command: ${cmd.action}${cmd.speedMs ? ` ${cmd.speedMs} ms` : ''}`);
    switch (cmd.action) {
      case 'ball':
        // Live: bowl now and keep the rhythm. Paused: bowl exactly one ball (step through the match).
        if (this.paused) await this.tick();
        else if (!this.ticking) this.schedule(0);
        break;
      case 'pause':
        this.paused = true;
        clearTimeout(this.timer);
        clearTimeout(this.pauseTimer);
        // The demo must stay live: a forgotten pause undoes itself.
        this.pauseTimer = setTimeout(
          () => void this.handle({ ...cmd, action: 'resume' }),
          PAUSE_AUTO_RESUME_MS,
        );
        await this.setStatus('paused');
        break;
      case 'resume':
        clearTimeout(this.pauseTimer);
        if (this.paused) {
          this.paused = false;
          await this.setStatus('live');
          this.schedule(0);
        }
        break;
      case 'reset':
        this.engine = MatchEngine.start(this.engineCfg, this.engine.cycle + 1);
        this.schedule(0);
        break;
      case 'speed':
        this.intervalMs = cmd.speedMs ?? this.intervalMs;
        this.schedule();
        break;
    }
  }

  private async setStatus(status: 'live' | 'paused'): Promise<void> {
    await this.prisma.match.update({ where: { id: DEMO_MATCH_ID }, data: { status } });
  }
}

function sameDelivery(d: BallDraft, b: Ball): boolean {
  return (
    d.cycle === b.cycle &&
    d.innings === b.innings &&
    d.over === b.over &&
    d.batter === b.batter &&
    d.bowler === b.bowler &&
    d.runsBat === b.runsBat &&
    d.extras === b.extras &&
    d.extraType === b.extraType &&
    d.wicketKind === b.wicketKind
  );
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
