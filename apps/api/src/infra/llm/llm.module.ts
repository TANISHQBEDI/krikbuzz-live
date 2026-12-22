import { Global, Logger, Module } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { FakeLlmClient } from './fake.client.js';
import { LLM_CLIENT } from './llm-client.js';
import { OpenAiCompatibleLlmClient } from './openai-compatible.client.js';

/** Picks the LLM implementation from config: the Strategy is chosen once, at wiring time. */
@Global()
@Module({
  providers: [
    {
      provide: LLM_CLIENT,
      inject: [AppConfig],
      useFactory: (config: AppConfig) => {
        if (config.llm.provider === 'openai-compatible') {
          const { host } = new URL(config.llm.baseUrl!);
          new Logger('LlmModule').log(
            `LLM: ${host} (fast: ${config.llm.modelFast}, smart: ${config.llm.modelSmart})`,
          );
          return new OpenAiCompatibleLlmClient(config.llm);
        }
        new Logger('LlmModule').warn(
          'LLM_PROVIDER=fake: no AI; commentary and summaries use templates, Ask refuses',
        );
        return new FakeLlmClient();
      },
    },
  ],
  exports: [LLM_CLIENT],
})
export class LlmModule {}
