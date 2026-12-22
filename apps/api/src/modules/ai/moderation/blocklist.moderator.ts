import { BLOCKLIST } from './blocklist.js';
import type { Moderator, Verdict } from './moderator.js';
import { compactOf, normalizeForMatching, wordsOf } from './normalize.js';

/**
 * First link: instant, free, works when the LLM is down.
 * Short terms must match a whole word (so "class" or "Scunthorpe" pass); spaced-out letters ("f.u.c.k") are joined into
 * a word first. Terms of 5+ letters are also searched inside the letters-only form ("mother-f-ucker", "chutiyaaa123").
 */
export class BlocklistModerator implements Moderator {
  readonly name = 'blocklist';
  private readonly words: Set<string>;
  private readonly longTerms: string[];

  constructor(terms: readonly string[] = BLOCKLIST) {
    const normalized = terms.map(normalizeForMatching);
    this.words = new Set(normalized);
    this.longTerms = normalized.filter((t) => t.length >= 5);
  }

  async check(text: string): Promise<Verdict | null> {
    const hitWord = wordsOf(text).some((w) => this.words.has(w));
    const compact = compactOf(text);
    const hitCompact = this.longTerms.some((t) => compact.includes(t));
    return hitWord || hitCompact ? { allowed: false, reason: 'abusive_language', by: this.name } : null;
  }
}
