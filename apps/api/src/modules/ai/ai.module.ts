import { Module } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { LLM_CLIENT, type LlmClient } from '../../infra/llm/llm-client.js';
import { SlidingWindowLimiter } from '../../infra/rate-limit/sliding-window.limiter.js';
import { AuthModule } from '../auth/auth.module.js';
import { AiController } from './ai.controller.js';
import { AskService } from './ask/ask.service.js';
import { MatchFactsService } from './facts/match-facts.service.js';
import { BlocklistModerator } from './moderation/blocklist.moderator.js';
import { LlmModerator } from './moderation/llm.moderator.js';
import { ModerationPipeline } from './moderation/moderation.pipeline.js';

/** AI on the API side: moderation (used by chat), Ask the match, summaries read endpoint. */
@Module({
  imports: [AuthModule],
  controllers: [AiController],
  providers: [
    AskService,
    MatchFactsService,
    SlidingWindowLimiter,
    {
      // The chain order lives here, in one place: cheap blocklist first, then the LLM.
      provide: ModerationPipeline,
      inject: [LLM_CLIENT, AppConfig],
      useFactory: (llm: LlmClient, config: AppConfig) =>
        new ModerationPipeline([
          new BlocklistModerator(),
          new LlmModerator(llm, config.llm.moderationTimeoutMs),
        ]),
    },
  ],
  exports: [ModerationPipeline],
})
export class AiModule {}
