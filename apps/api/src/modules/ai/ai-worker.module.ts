import { Module } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { LLM_CLIENT, type LlmClient } from '../../infra/llm/llm-client.js';
import { TokenBucket } from '../../infra/rate-limit/token-bucket.js';
import { PrismaCommentaryCacheStore } from './commentary/commentary-cache.store.js';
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

/** AI in the Worker: per-ball commentary and innings summaries, both observers of `ball.appended`. */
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
  ],
  exports: [CommentaryService, InningsSummaryService],
})
export class AiWorkerModule {}
