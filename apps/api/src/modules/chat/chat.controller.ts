import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { ChatMessageEvent } from '@krikbuzz/shared';
import { Auth, CurrentUser } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  type ChatHistoryQuery,
  ChatHistoryQuerySchema,
  type PostChatDto,
  PostChatSchema,
} from './chat.schemas.js';
import { ChatService } from './chat.service.js';

@Controller('matches/:id/chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  /** 201 message (also broadcast as a `chat` WS event) — 400, 401, 404, 422 blocked_by_moderation, 429 + Retry-After. */
  @Post()
  @Auth()
  post(
    @Param('id') matchId: string,
    @CurrentUser() user: AuthUser,
    @Body({ schema: PostChatSchema }) dto: PostChatDto,
  ): Promise<ChatMessageEvent> {
    return this.chat.post(user.id, matchId, dto.text);
  }

  @Get()
  history(
    @Param('id') matchId: string,
    @Query({ schema: ChatHistoryQuerySchema }) q: ChatHistoryQuery,
  ): Promise<{ messages: ChatMessageEvent[] }> {
    return this.chat.history(matchId, q);
  }
}
