import { Module } from '@nestjs/common';
import { LLM_CLIENT, type LlmClient } from '../../infra/llm/llm-client.js';
import { BlocklistModerator } from './moderation/blocklist.moderator.js';
import { LlmModerator } from './moderation/llm.moderator.js';
import { ModerationPipeline } from './moderation/moderation.pipeline.js';

/** AI features. The chain order lives here, in one place: cheap blocklist first, then the LLM. */
@Module({
  providers: [
    {
      provide: ModerationPipeline,
      inject: [LLM_CLIENT],
      useFactory: (llm: LlmClient) =>
        new ModerationPipeline([new BlocklistModerator(), new LlmModerator(llm)]),
    },
  ],
  exports: [ModerationPipeline],
})
export class AiModule {}
