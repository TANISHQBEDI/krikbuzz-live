export type Verdict = { allowed: true } | { allowed: false; reason: string; by: string };

/**
 * One link of the moderation chain (PATTERNS B4 Chain of Responsibility).
 * Return a verdict to decide, or `null` to pass the message to the next moderator.
 */
export interface Moderator {
  readonly name: string;
  check(text: string): Promise<Verdict | null>;
}
