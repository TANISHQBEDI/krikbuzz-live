import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import type { CommentaryCacheStore } from './commentator.js';

@Injectable()
export class PrismaCommentaryCacheStore implements CommentaryCacheStore {
  constructor(private readonly prisma: PrismaService) {}

  async get(key: string): Promise<string | null> {
    return (await this.prisma.commentaryCache.findUnique({ where: { key } }))?.text ?? null;
  }

  async set(key: string, text: string): Promise<void> {
    await this.prisma.commentaryCache.upsert({ where: { key }, create: { key, text }, update: { text } });
  }
}
