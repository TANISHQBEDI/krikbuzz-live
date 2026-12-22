import { Global, Logger, Module } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { FakeLlmClient } from './fake.client.js';
import { GroqLlmClient } from './groq.client.js';
import { LLM_CLIENT } from './llm-client.js';

/** Picks the LLM implementation from config: the Strategy is chosen once, at wiring time. */
@Global()
@Module({
  providers: [
    {
      provide: LLM_CLIENT,
      inject: [AppConfig],
      useFactory: (config: AppConfig) => {
        if (config.llm.provider === 'groq') return new GroqLlmClient(config.llm);
        new Logger('LlmModule').warn('LLM_PROVIDER=fake: AI features use canned responses');
        return new FakeLlmClient();
      },
    },
  ],
  exports: [LLM_CLIENT],
})
export class LlmModule {}
