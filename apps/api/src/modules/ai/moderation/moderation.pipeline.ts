import type { Moderator, Verdict } from './moderator.js';

/** Runs moderators in order; the first one that decides wins; nobody objecting = allowed (PATTERNS B4). */
export class ModerationPipeline {
  constructor(private readonly chain: readonly Moderator[]) {}

  async check(text: string): Promise<Verdict> {
    for (const moderator of this.chain) {
      const verdict = await moderator.check(text);
      if (verdict) return verdict;
    }
    return { allowed: true };
  }
}
