import { Module } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { LLM_CLIENT, type LlmClient } from '../../infra/llm/llm-client.js';
import { TokenBucket } from '../../infra/rate-limit/token-bucket.js';
import { DEMO_TEAMS } from '../../domain/simulator/squads.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DEMO_MATCH_ID } from '../simulator/simulator.service.js';
import { BatchCommentator } from './commentary/batch-commentator.js';
import { PrismaCommentaryCacheStore } from './commentary/commentary-cache.store.js';
import { CommentaryWarmer } from './commentary/commentary-warmer.js';
import { COMMENTATOR, CommentaryService } from './commentary/commentary.service.js';
import {
  BudgetedCommentator,
  CachingCommentator,
  type Commentator,
  GuardedCommentator,
  LlmCommentator,
  TemplateCommentator,
} from './commentary/commentator.js';
import { MatchFactsService } from './facts/match-facts.service.js';
import { ROSTER } from './roster.js';
import { InningsSummaryService } from './summary/innings-summary.service.js';

/**
 * AI in the Worker: per-ball commentary and innings summaries (both observers of `ball.appended`), and the commentary
 * warm-up that fills the cache for every scripted delivery.
 */
@Module({
  providers: [
    PrismaCommentaryCacheStore,
    MatchFactsService,
    CommentaryService,
    InningsSummaryService,
    {
      // The decorator stack (PATTERNS B1), assembled in one place.
      provide: COMMENTATOR,
      inject: [LLM_CLIENT, AppConfig, PrismaCommentaryCacheStore],
      useFactory: (llm: LlmClient, config: AppConfig, cache: PrismaCommentaryCacheStore): Commentator => {
        // No provider configured: templates directly (no pointless calls, no warning per ball).
        if (config.llm.provider === 'fake') return new TemplateCommentator();
        const { commentaryPerMin: perMin, commentaryPerDay: perDay } = config.llm;
        return new CachingCommentator(
          cache,
          new GuardedCommentator(
            new BudgetedCommentator(
              new TokenBucket(perMin, perMin, Date.now, perDay),
              new LlmCommentator(llm),
            ),
            new TemplateCommentator(),
            ROSTER,
          ),
          ROSTER,
        );
      },
    },
    {
      // Batch-writes AI commentary for every scripted delivery at boot (PATTERNS A16).
      provide: CommentaryWarmer,
      inject: [LLM_CLIENT, AppConfig, PrismaCommentaryCacheStore, PrismaService],
      useFactory: (
        llm: LlmClient,
        config: AppConfig,
        cache: PrismaCommentaryCacheStore,
        prisma: PrismaService,
      ) =>
        new CommentaryWarmer(new BatchCommentator(llm, ROSTER), cache, {
          enabled: config.llm.provider !== 'fake' && config.llm.commentaryWarmup,
          engine: {
            oversPerInnings: config.sim.oversPerInnings,
            teams: DEMO_TEAMS,
            scriptCount: config.sim.scriptCount,
          },
          gapMs: config.llm.commentaryWarmupGapMs,
          currentCycle: async () =>
            (await prisma.match.findUnique({ where: { id: DEMO_MATCH_ID }, select: { cycle: true } }))
              ?.cycle ?? 1,
        }),
    },
  ],
  exports: [CommentaryService, InningsSummaryService],
})
export class AiWorkerModule {}
