import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import type { WarmStore } from './commentary-warmer.js';

@Injectable()
export class PrismaCommentaryCacheStore implements WarmStore {
  constructor(private readonly prisma: PrismaService) {}

  async get(key: string): Promise<string | null> {
    return (await this.prisma.commentaryCache.findUnique({ where: { key } }))?.text ?? null;
  }

  async existing(keys: string[]): Promise<Set<string>> {
    const rows = await this.prisma.commentaryCache.findMany({
      where: { key: { in: keys } },
      select: { key: true },
    });
    return new Set(rows.map((r) => r.key));
  }

  async set(key: string, text: string): Promise<void> {
    await this.prisma.commentaryCache.upsert({ where: { key }, create: { key, text }, update: { text } });
  }
}
