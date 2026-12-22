import { Module } from '@nestjs/common';
import { SlidingWindowLimiter } from '../../infra/rate-limit/sliding-window.limiter.js';
import { AiModule } from '../ai/ai.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';

@Module({
  imports: [AuthModule, AiModule],
  controllers: [ChatController],
  providers: [ChatService, SlidingWindowLimiter],
})
export class ChatModule {}
